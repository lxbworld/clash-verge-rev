use crate::config::smart_route::{
    DEFAULT_SMART_GROUP, ISmartRoute, provider_cache_path, provider_name, site_group_name, subscription_prefix,
};
use anyhow::{Result, bail};
use serde_yaml_ng::{Mapping, Value};
use std::collections::HashSet;

fn take_list(config: &mut Mapping, key: &str) -> Result<Vec<Value>> {
    match config.remove(key) {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Sequence(list)) => Ok(list),
        _ => bail!("Expected a list for {key}"),
    }
}

fn take_mapping(config: &mut Mapping, key: &str) -> Result<Mapping> {
    match config.remove(key) {
        None | Some(Value::Null) => Ok(Mapping::new()),
        Some(Value::Mapping(map)) => Ok(map),
        _ => bail!("Expected a mapping for {key}"),
    }
}

fn has_catchall_rule(rules: &[Value]) -> bool {
    rules.iter().any(|rule| {
        rule.as_str()
            .and_then(|line| line.split_once(','))
            .is_some_and(|(kind, _)| {
                let kind = kind.trim();
                kind.eq_ignore_ascii_case("MATCH") || kind.eq_ignore_ascii_case("FINAL")
            })
    })
}

fn build_select_group(name: &str, provider_uses: &[String], direct_proxies: &[String]) -> Value {
    let mut group = Mapping::new();
    group.insert("name".into(), name.into());
    group.insert("type".into(), "select".into());

    if !provider_uses.is_empty() {
        let use_list: Vec<Value> = provider_uses.iter().map(|p| Value::from(p.as_str())).collect();
        group.insert("use".into(), Value::Sequence(use_list));
    }

    let mut members: Vec<Value> = direct_proxies.iter().map(|p| Value::from(p.as_str())).collect();
    // Always keep DIRECT as the trailing fallback so validation succeeds even before HTTP providers download.
    if !direct_proxies.iter().any(|p| p == "DIRECT") {
        members.push(Value::from("DIRECT"));
    }
    group.insert("proxies".into(), Value::Sequence(members));

    Value::Mapping(group)
}

pub(super) fn apply(config: &mut Mapping, settings: &ISmartRoute, prepend_end: usize) -> Result<()> {
    if !settings.has_active_routing() {
        return Ok(());
    }

    let mut providers = take_mapping(config, "proxy-providers")?;
    let mut groups = take_list(config, "proxy-groups")?;
    let mut rules = take_list(config, "rules")?;

    let existing_provider_names: Vec<String> = if settings.include_active_profile_proxies {
        providers
            .keys()
            .filter_map(Value::as_str)
            .filter(|name| !name.starts_with("smart-sub-"))
            .map(ToOwned::to_owned)
            .collect()
    } else {
        Vec::new()
    };

    let existing_proxy_names: Vec<String> = if settings.include_active_profile_proxies {
        config
            .get("proxies")
            .and_then(Value::as_sequence)
            .map_or_default(|list| {
                list.iter()
                    .filter_map(|item| item.get("name").and_then(Value::as_str))
                    .map(ToOwned::to_owned)
                    .collect()
            })
    } else {
        Vec::new()
    };

    let mut smart_provider_names = Vec::new();
    for sub in settings.subscriptions.iter().filter(|sub| sub.enabled) {
        let pname = provider_name(&sub.id);
        let mut provider = Mapping::new();
        provider.insert("type".into(), "http".into());
        provider.insert("url".into(), sub.url.as_str().into());
        provider.insert("interval".into(), sub.update_interval_secs.into());
        provider.insert("path".into(), provider_cache_path(&sub.id).into());

        let mut health = Mapping::new();
        health.insert("enable".into(), true.into());
        health.insert("url".into(), "https://www.gstatic.com/generate_204".into());
        health.insert("interval".into(), 600u64.into());
        provider.insert("health-check".into(), Value::Mapping(health));

        let prefix = subscription_prefix(&sub.name);
        if !prefix.is_empty() {
            let mut override_map = Mapping::new();
            override_map.insert("additional-prefix".into(), prefix.into());
            provider.insert("override".into(), Value::Mapping(override_map));
        }

        providers.insert(pname.as_str().into(), Value::Mapping(provider));
        smart_provider_names.push(pname);
    }

    let mut all_provider_uses = smart_provider_names;
    all_provider_uses.extend(existing_provider_names);

    let mut generated_group_names: HashSet<String> = HashSet::new();
    let mut generated_groups = Vec::new();
    let mut managed_rules = Vec::new();

    for site in settings
        .sites
        .iter()
        .filter(|site| site.enabled && !site.domains.is_empty())
    {
        let group_name = site_group_name(&site.id);
        generated_group_names.insert(group_name.clone());
        generated_groups.push(build_select_group(
            &group_name,
            &all_provider_uses,
            &existing_proxy_names,
        ));
        for domain in &site.domains {
            managed_rules.push(Value::from(format!("DOMAIN-SUFFIX,{domain},{group_name}")));
        }
    }

    let needs_default_group = !all_provider_uses.is_empty() || !has_catchall_rule(&rules);
    if needs_default_group {
        generated_group_names.insert(DEFAULT_SMART_GROUP.to_owned());
        generated_groups.push(build_select_group(
            DEFAULT_SMART_GROUP,
            &all_provider_uses,
            &existing_proxy_names,
        ));
    }

    groups.retain(|group| {
        group
            .get("name")
            .and_then(Value::as_str)
            .is_none_or(|name| !generated_group_names.contains(name))
    });
    generated_groups.extend(groups);
    groups = generated_groups;

    let insert_at = prepend_end.min(rules.len());
    rules.splice(insert_at..insert_at, managed_rules);

    if !has_catchall_rule(&rules) {
        rules.push(Value::from(format!("MATCH,{DEFAULT_SMART_GROUP}")));
    }

    if !providers.is_empty() {
        config.insert("proxy-providers".into(), Value::Mapping(providers));
    }
    config.insert("proxy-groups".into(), Value::Sequence(groups));
    config.insert("rules".into(), Value::Sequence(rules));

    if !config.contains_key("mode") {
        config.insert("mode".into(), "rule".into());
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::smart_route::{SmartSiteRule, SmartSubscription};
    use anyhow::Context as _;

    fn sample_settings() -> ISmartRoute {
        ISmartRoute {
            enabled: true,
            include_active_profile_proxies: true,
            subscriptions: vec![
                SmartSubscription {
                    id: "alpha".to_owned(),
                    name: "AlphaVPN".to_owned(),
                    url: "https://alpha.example/sub".to_owned(),
                    enabled: true,
                    update_interval_secs: 3600,
                },
                SmartSubscription {
                    id: "beta".to_owned(),
                    name: "BetaVPN".to_owned(),
                    url: "https://beta.example/sub".to_owned(),
                    enabled: true,
                    update_interval_secs: 7200,
                },
            ],
            sites: vec![
                SmartSiteRule {
                    id: "chatgpt".to_owned(),
                    name: "ChatGPT".to_owned(),
                    test_url: "https://chatgpt.com".to_owned(),
                    domains: vec!["chatgpt.com".to_owned(), "openai.com".to_owned()],
                    enabled: true,
                    auto_switch: true,
                    pinned_proxy: None,
                    interval_secs_override: None,
                },
                SmartSiteRule {
                    id: "github".to_owned(),
                    name: "GitHub".to_owned(),
                    test_url: "https://github.com".to_owned(),
                    domains: vec!["github.com".to_owned()],
                    enabled: true,
                    auto_switch: true,
                    pinned_proxy: None,
                    interval_secs_override: None,
                },
            ],
            ..Default::default()
        }
    }

    #[test]
    fn injects_multi_subscription_providers_and_per_site_groups_and_rules() -> Result<()> {
        let mut config: Mapping = serde_yaml_ng::from_str(
            r"
proxies:
  - {name: LocalNode, type: direct}
proxy-groups:
  - {name: Proxy, type: select, proxies: [LocalNode]}
rules:
  - DOMAIN,priority.example,REJECT
  - MATCH,Proxy
",
        )?;

        apply(&mut config, &sample_settings(), 1)?;

        let providers = config["proxy-providers"].as_mapping().context("missing providers")?;
        assert!(providers.contains_key("smart-sub-alpha"));
        assert!(providers.contains_key("smart-sub-beta"));
        assert_eq!(
            providers["smart-sub-alpha"]["override"]["additional-prefix"],
            "[AlphaVPN] "
        );

        let groups = config["proxy-groups"].as_sequence().context("missing groups")?;
        assert_eq!(groups[0]["name"], "smart-site-chatgpt");
        assert_eq!(groups[1]["name"], "smart-site-github");
        assert_eq!(groups[2]["name"], DEFAULT_SMART_GROUP);
        assert_eq!(groups[3]["name"], "Proxy");

        let rules = config["rules"].as_sequence().context("missing rules")?;
        assert_eq!(rules[0], "DOMAIN,priority.example,REJECT");
        assert_eq!(rules[1], "DOMAIN-SUFFIX,chatgpt.com,smart-site-chatgpt");
        assert_eq!(rules[2], "DOMAIN-SUFFIX,openai.com,smart-site-chatgpt");
        assert_eq!(rules[3], "DOMAIN-SUFFIX,github.com,smart-site-github");
        assert_eq!(rules[4], "MATCH,Proxy");
        Ok(())
    }

    #[test]
    fn standalone_mode_without_profile_adds_smart_default_match_rule() -> Result<()> {
        let mut config = Mapping::new();
        apply(&mut config, &sample_settings(), 0)?;

        let rules = config["rules"].as_sequence().context("missing rules")?;
        assert_eq!(rules.last(), Some(&Value::from(format!("MATCH,{DEFAULT_SMART_GROUP}"))));
        assert_eq!(config["mode"], "rule");
        Ok(())
    }
}
