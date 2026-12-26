use crate::utils::{dirs, help};
use anyhow::{Result, ensure};
use clash_verge_logging::{Type, logging};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const DEFAULT_SMART_GROUP: &str = "smart-default";
pub const DEFAULT_CHECK_INTERVAL_SECS: u64 = 300;
pub const MIN_CHECK_INTERVAL_SECS: u64 = 15;
pub const DEFAULT_TIMEOUT_MS: u32 = 5000;
pub const DEFAULT_TOLERANCE_MS: u32 = 50;
pub const DEFAULT_MAX_CONCURRENCY: usize = 12;
pub const DEFAULT_SUB_UPDATE_INTERVAL_SECS: u64 = 3600;

const fn default_true() -> bool {
    true
}

const fn default_check_interval_secs() -> u64 {
    DEFAULT_CHECK_INTERVAL_SECS
}

const fn default_timeout_ms() -> u32 {
    DEFAULT_TIMEOUT_MS
}

const fn default_tolerance_ms() -> u32 {
    DEFAULT_TOLERANCE_MS
}

const fn default_max_concurrency() -> usize {
    DEFAULT_MAX_CONCURRENCY
}

const fn default_sub_update_interval_secs() -> u64 {
    DEFAULT_SUB_UPDATE_INTERVAL_SECS
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SmartSubscription {
    pub id: String,
    pub name: String,
    pub url: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_sub_update_interval_secs")]
    pub update_interval_secs: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SmartSiteRule {
    pub id: String,
    pub name: String,
    pub test_url: String,
    #[serde(default)]
    pub domains: Vec<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub auto_switch: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pinned_proxy: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interval_secs_override: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ISmartRoute {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_check_interval_secs")]
    pub check_interval_secs: u64,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: u32,
    #[serde(default = "default_tolerance_ms")]
    pub switch_tolerance_ms: u32,
    #[serde(default = "default_max_concurrency")]
    pub max_concurrency: usize,
    #[serde(default = "default_true")]
    pub include_active_profile_proxies: bool,
    #[serde(default)]
    pub subscriptions: Vec<SmartSubscription>,
    #[serde(default)]
    pub sites: Vec<SmartSiteRule>,
}

impl Default for ISmartRoute {
    fn default() -> Self {
        Self {
            enabled: true,
            check_interval_secs: DEFAULT_CHECK_INTERVAL_SECS,
            timeout_ms: DEFAULT_TIMEOUT_MS,
            switch_tolerance_ms: DEFAULT_TOLERANCE_MS,
            max_concurrency: DEFAULT_MAX_CONCURRENCY,
            include_active_profile_proxies: true,
            subscriptions: Vec::new(),
            sites: Vec::new(),
        }
    }
}

pub fn sanitize_id(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() {
        help::get_uid("sr")
    } else {
        cleaned
    }
}

pub fn provider_name(sub_id: &str) -> String {
    format!("smart-sub-{}", sanitize_id(sub_id))
}

pub fn provider_cache_path(sub_id: &str) -> String {
    format!("./smart_providers/{}.yaml", sanitize_id(sub_id))
}

pub fn site_group_name(site_id: &str) -> String {
    format!("smart-site-{}", sanitize_id(site_id))
}

pub fn subscription_prefix(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        String::new()
    } else {
        format!("[{trimmed}] ")
    }
}

pub fn extract_host_from_url(input: &str) -> Option<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let authority = without_scheme.split(['/', '?', '#']).next().unwrap_or_default();
    let host_port = authority.rsplit('@').next().unwrap_or_default();
    let host = if let Some(rest) = host_port.strip_prefix('[') {
        rest.split(']').next().unwrap_or_default()
    } else {
        host_port.split(':').next().unwrap_or_default()
    };
    let host = host.trim().trim_matches('.').to_ascii_lowercase();
    if host.is_empty() || host.contains(char::is_whitespace) || host.contains(',') {
        return None;
    }
    Some(host)
}

pub fn normalize_domain_entry(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let host = extract_host_from_url(trimmed)?;
    let normalized = host
        .strip_prefix("*.")
        .or_else(|| host.strip_prefix('.'))
        .unwrap_or(&host)
        .to_owned();
    if normalized.is_empty() { None } else { Some(normalized) }
}

pub fn normalize_site_domains(test_url: &str, domains: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut normalized = Vec::new();
    for raw in domains {
        if let Some(domain) = normalize_domain_entry(raw)
            && seen.insert(domain.clone())
        {
            normalized.push(domain);
        }
    }
    if normalized.is_empty()
        && let Some(host) = extract_host_from_url(test_url)
    {
        let root = host.strip_prefix("www.").unwrap_or(&host).to_owned();
        if !root.is_empty() {
            normalized.push(root);
        }
    }
    normalized
}

fn is_http_url(url: &str) -> bool {
    let trimmed = url.trim();
    (trimmed.starts_with("http://") || trimmed.starts_with("https://")) && extract_host_from_url(trimmed).is_some()
}

impl ISmartRoute {
    pub fn has_active_routing(&self) -> bool {
        self.enabled
            && (!self.subscriptions.iter().all(|sub| !sub.enabled)
                || self.sites.iter().any(|site| site.enabled && !site.domains.is_empty()))
    }

    pub fn validated(mut self) -> Result<Self> {
        self.check_interval_secs = self.check_interval_secs.max(MIN_CHECK_INTERVAL_SECS);
        self.timeout_ms = self.timeout_ms.clamp(1000, 30_000);
        self.switch_tolerance_ms = self.switch_tolerance_ms.min(5000);
        self.max_concurrency = self.max_concurrency.clamp(1, 32);

        let mut seen_sub_ids = HashSet::new();
        for (idx, sub) in self.subscriptions.iter_mut().enumerate() {
            sub.id = sanitize_id(&sub.id);
            while !seen_sub_ids.insert(sub.id.clone()) {
                sub.id = help::get_uid("sub");
            }
            sub.url = sub.url.trim().to_owned();
            ensure!(
                is_http_url(&sub.url),
                "Subscription #{} has an invalid HTTP(S) URL: {}",
                idx + 1,
                sub.url
            );
            sub.name = sub.name.trim().to_owned();
            if sub.name.is_empty() {
                sub.name = format!("Sub {}", idx + 1);
            }
            sub.update_interval_secs = sub.update_interval_secs.max(300);
        }

        let mut seen_site_ids = HashSet::new();
        for (idx, site) in self.sites.iter_mut().enumerate() {
            site.id = sanitize_id(&site.id);
            while !seen_site_ids.insert(site.id.clone()) {
                site.id = help::get_uid("site");
            }
            site.test_url = site.test_url.trim().to_owned();
            if !site.test_url.starts_with("http://") && !site.test_url.starts_with("https://") {
                site.test_url = format!("https://{}", site.test_url);
            }
            ensure!(
                is_http_url(&site.test_url),
                "Website #{} has an invalid URL: {}",
                idx + 1,
                site.test_url
            );
            site.domains = normalize_site_domains(&site.test_url, &site.domains);
            ensure!(
                !site.domains.is_empty(),
                "Website #{} must match at least one domain",
                idx + 1
            );
            site.name = site.name.trim().to_owned();
            if site.name.is_empty() {
                site.name = site.domains[0].clone();
            }
            site.pinned_proxy = site
                .pinned_proxy
                .take()
                .map(|p| p.trim().to_owned())
                .filter(|p| !p.is_empty());
            site.interval_secs_override = site
                .interval_secs_override
                .map(|secs| secs.max(MIN_CHECK_INTERVAL_SECS));
        }

        Ok(self)
    }

    pub fn effective_site_interval_secs(&self, site: &SmartSiteRule) -> u64 {
        site.interval_secs_override
            .unwrap_or(self.check_interval_secs)
            .max(MIN_CHECK_INTERVAL_SECS)
    }
}

pub(crate) async fn load_smart_route() -> ISmartRoute {
    let path = match dirs::smart_route_path() {
        Ok(p) => p,
        Err(err) => {
            logging!(error, Type::Config, "failed to get smart_route path: {err:#}");
            return ISmartRoute::default();
        }
    };

    if !path.exists() {
        return ISmartRoute::default();
    }

    match help::read_yaml::<ISmartRoute>(&path).await {
        Ok(config) => config.validated().unwrap_or_default(),
        Err(err) => {
            logging!(error, Type::Config, "failed to read smart_route.yaml: {err:#}");
            ISmartRoute::default()
        }
    }
}

pub(crate) async fn save_smart_route(config: &ISmartRoute) -> Result<()> {
    help::save_yaml(
        &dirs::smart_route_path()?,
        config,
        Some("# Smart Route Multi-Subscription Config for Clash Verge"),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_host_and_normalizes_site_domains() {
        assert_eq!(
            extract_host_from_url("https://www.YouTube.com:443/watch?v=1"),
            Some("www.youtube.com".to_owned())
        );
        assert_eq!(
            normalize_site_domains("https://www.youtube.com/generate_204", &[]),
            vec!["youtube.com".to_owned()]
        );
        assert_eq!(
            normalize_site_domains(
                "https://chatgpt.com",
                &[
                    "*.chatgpt.com".to_owned(),
                    "https://openai.com/api".to_owned(),
                    "chatgpt.com".to_owned()
                ]
            ),
            vec!["chatgpt.com".to_owned(), "openai.com".to_owned()]
        );
    }

    #[test]
    fn validates_and_clamps_smart_route_config() -> Result<()> {
        let cfg = ISmartRoute {
            enabled: true,
            check_interval_secs: 5,
            timeout_ms: 100,
            switch_tolerance_ms: 99999,
            max_concurrency: 100,
            include_active_profile_proxies: true,
            subscriptions: vec![SmartSubscription {
                id: "sub 1!".to_owned(),
                name: " ".to_owned(),
                url: "https://example.com/sub.yaml".to_owned(),
                enabled: true,
                update_interval_secs: 10,
            }],
            sites: vec![SmartSiteRule {
                id: "chat".to_owned(),
                name: String::new(),
                test_url: "chatgpt.com".to_owned(),
                domains: vec![],
                enabled: true,
                auto_switch: true,
                pinned_proxy: Some("  ".to_owned()),
                interval_secs_override: Some(3),
            }],
        }
        .validated()?;

        assert_eq!(cfg.check_interval_secs, MIN_CHECK_INTERVAL_SECS);
        assert_eq!(cfg.timeout_ms, 1000);
        assert_eq!(cfg.switch_tolerance_ms, 5000);
        assert_eq!(cfg.max_concurrency, 32);
        assert_eq!(cfg.subscriptions[0].id, "sub1");
        assert_eq!(cfg.subscriptions[0].name, "Sub 1");
        assert_eq!(cfg.subscriptions[0].update_interval_secs, 300);
        assert_eq!(cfg.sites[0].test_url, "https://chatgpt.com");
        assert_eq!(cfg.sites[0].domains, vec!["chatgpt.com"]);
        assert_eq!(cfg.sites[0].name, "chatgpt.com");
        assert_eq!(cfg.sites[0].pinned_proxy, None);
        assert_eq!(cfg.sites[0].interval_secs_override, Some(MIN_CHECK_INTERVAL_SECS));
        Ok(())
    }
}
