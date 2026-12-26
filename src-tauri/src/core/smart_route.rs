use crate::{
    config::{
        Config,
        smart_route::{
            DEFAULT_SMART_GROUP, ISmartRoute, SmartSiteRule, provider_name, save_smart_route, site_group_name,
        },
    },
    core::{CoreManager, handle::Handle},
    process::AsyncHandler,
    singleton,
    utils::resolve::is_resolve_done,
};
use anyhow::{Context as _, Result};
use clash_verge_logging::{Type, logging};
use futures::stream::{self, StreamExt as _};
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tauri_plugin_mihomo::models::{Proxies, ProxyProviders};
use tokio::sync::{Notify, Semaphore};

const MAX_RECENT_SWITCHES: usize = 50;
const TOP_CANDIDATES_LIMIT: usize = 8;
const BUILTIN_PROXIES: [&str; 5] = ["DIRECT", "REJECT", "REJECT-DROP", "PASS", "COMPATIBLE"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SmartCandidate {
    pub proxy_name: String,
    pub subscription_name: Option<String>,
    pub delay_ms: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SmartSubscriptionStatus {
    pub id: String,
    pub name: String,
    pub provider_name: String,
    pub enabled: bool,
    pub node_count: u32,
    pub updated_at: Option<String>,
    pub status: String,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SmartSiteStatus {
    pub site_id: String,
    pub group_name: String,
    pub current_proxy: Option<String>,
    pub current_subscription: Option<String>,
    pub current_delay_ms: Option<u32>,
    pub probing: bool,
    pub last_checked_at: Option<i64>,
    pub last_switched_at: Option<i64>,
    pub next_check_at: Option<i64>,
    pub candidate_count: u32,
    pub reachable_count: u32,
    pub top_candidates: Vec<SmartCandidate>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SmartSwitchEvent {
    pub timestamp: i64,
    pub site_id: String,
    pub site_name: String,
    pub from_proxy: Option<String>,
    pub from_delay_ms: Option<u32>,
    pub to_proxy: String,
    pub to_subscription: Option<String>,
    pub to_delay_ms: u32,
    pub reason: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct SmartRouteSnapshot {
    pub enabled: bool,
    pub probing_all: bool,
    pub total_nodes: u32,
    pub subscriptions: Vec<SmartSubscriptionStatus>,
    pub sites: Vec<SmartSiteStatus>,
    pub recent_switches: Vec<SmartSwitchEvent>,
    pub last_full_check_at: Option<i64>,
    pub next_check_at: Option<i64>,
}

#[derive(Default)]
struct EngineState {
    probing_all: bool,
    total_nodes: u32,
    subscriptions: HashMap<String, SmartSubscriptionStatus>,
    sites: HashMap<String, SmartSiteStatus>,
    recent_switches: VecDeque<SmartSwitchEvent>,
    last_full_check_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct SwitchDecision {
    chosen_proxy: String,
    chosen_delay_ms: u32,
    chosen_subscription: Option<String>,
    switched: bool,
    reason: &'static str,
    previous_delay_ms: Option<u32>,
}

fn is_builtin_proxy(name: &str) -> bool {
    BUILTIN_PROXIES.iter().any(|builtin| builtin.eq_ignore_ascii_case(name))
}

fn infer_subscription_from_prefix(proxy_name: &str) -> Option<String> {
    let rest = proxy_name.strip_prefix('[')?;
    let (prefix, _) = rest.split_once("] ")?;
    let trimmed = prefix.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

fn select_best_candidate(
    candidates: &[SmartCandidate],
    current_proxy: Option<&str>,
    tolerance_ms: u32,
) -> Option<SwitchDecision> {
    let mut ranked: Vec<&SmartCandidate> = candidates
        .iter()
        .filter(|c| c.delay_ms > 0 && !is_builtin_proxy(&c.proxy_name))
        .collect();
    ranked.sort_by(|a, b| {
        a.delay_ms
            .cmp(&b.delay_ms)
            .then_with(|| a.proxy_name.cmp(&b.proxy_name))
    });

    let best = *ranked.first()?;
    let current_real = current_proxy.filter(|name| !is_builtin_proxy(name));

    if let Some(current_name) = current_real {
        if let Some(current_entry) = ranked.iter().find(|c| c.proxy_name == current_name) {
            if current_entry.proxy_name == best.proxy_name {
                return Some(SwitchDecision {
                    chosen_proxy: current_entry.proxy_name.clone(),
                    chosen_delay_ms: current_entry.delay_ms,
                    chosen_subscription: current_entry.subscription_name.clone(),
                    switched: false,
                    reason: "keep",
                    previous_delay_ms: Some(current_entry.delay_ms),
                });
            }
            if best.delay_ms.saturating_add(tolerance_ms) < current_entry.delay_ms {
                return Some(SwitchDecision {
                    chosen_proxy: best.proxy_name.clone(),
                    chosen_delay_ms: best.delay_ms,
                    chosen_subscription: best.subscription_name.clone(),
                    switched: true,
                    reason: "faster",
                    previous_delay_ms: Some(current_entry.delay_ms),
                });
            }
            return Some(SwitchDecision {
                chosen_proxy: current_entry.proxy_name.clone(),
                chosen_delay_ms: current_entry.delay_ms,
                chosen_subscription: current_entry.subscription_name.clone(),
                switched: false,
                reason: "within_tolerance",
                previous_delay_ms: Some(current_entry.delay_ms),
            });
        }
        return Some(SwitchDecision {
            chosen_proxy: best.proxy_name.clone(),
            chosen_delay_ms: best.delay_ms,
            chosen_subscription: best.subscription_name.clone(),
            switched: true,
            reason: "failover",
            previous_delay_ms: None,
        });
    }

    Some(SwitchDecision {
        chosen_proxy: best.proxy_name.clone(),
        chosen_delay_ms: best.delay_ms,
        chosen_subscription: best.subscription_name.clone(),
        switched: true,
        reason: "initial",
        previous_delay_ms: None,
    })
}

fn build_provider_proxy_index(
    config: &ISmartRoute,
    providers: Option<&ProxyProviders>,
) -> (HashMap<String, String>, HashMap<String, SmartSubscriptionStatus>, u32) {
    let mut proxy_to_sub = HashMap::new();
    let mut sub_statuses = HashMap::new();
    let mut total_nodes = 0u32;

    let sub_by_provider: HashMap<String, (&str, &str, bool)> = config
        .subscriptions
        .iter()
        .map(|sub| {
            (
                provider_name(&sub.id),
                (sub.id.as_str(), sub.name.as_str(), sub.enabled),
            )
        })
        .collect();

    if let Some(providers) = providers {
        for (pname, provider) in &providers.providers {
            let sub_label = sub_by_provider
                .get(pname)
                .map_or_else(|| pname.clone(), |(_, name, _)| (*name).to_owned());

            for proxy in &provider.proxies {
                proxy_to_sub.insert(proxy.name.clone(), sub_label.clone());
            }

            if let Some((sub_id, sub_name, enabled)) = sub_by_provider.get(pname) {
                let count = provider.proxies.len() as u32;
                total_nodes = total_nodes.saturating_add(count);
                let status = if !*enabled {
                    "disabled"
                } else if count > 0 {
                    "ready"
                } else {
                    "empty"
                };
                sub_statuses.insert(
                    (*sub_id).to_owned(),
                    SmartSubscriptionStatus {
                        id: (*sub_id).to_owned(),
                        name: (*sub_name).to_owned(),
                        provider_name: pname.clone(),
                        enabled: *enabled,
                        node_count: count,
                        updated_at: provider.updated_at.clone(),
                        status: status.to_owned(),
                        last_error: None,
                    },
                );
            }
        }
    }

    for sub in &config.subscriptions {
        sub_statuses
            .entry(sub.id.clone())
            .or_insert_with(|| SmartSubscriptionStatus {
                id: sub.id.clone(),
                name: sub.name.clone(),
                provider_name: provider_name(&sub.id),
                enabled: sub.enabled,
                node_count: 0,
                updated_at: None,
                status: if sub.enabled { "empty" } else { "disabled" }.to_owned(),
                last_error: None,
            });
    }

    (proxy_to_sub, sub_statuses, total_nodes)
}

pub struct SmartRouteEngine {
    state: RwLock<EngineState>,
    wakeup: Notify,
    started: AtomicBool,
    probe_lock: tokio::sync::Mutex<()>,
}

singleton!(SmartRouteEngine, SMART_ROUTE_ENGINE);

impl SmartRouteEngine {
    fn new() -> Self {
        Self {
            state: RwLock::new(EngineState::default()),
            wakeup: Notify::new(),
            started: AtomicBool::new(false),
            probe_lock: tokio::sync::Mutex::new(()),
        }
    }

    pub fn start(&self) {
        if self.started.swap(true, Ordering::AcqRel) {
            return;
        }
        AsyncHandler::spawn(|| async {
            Self::global().scheduler_loop().await;
        });
    }

    pub fn notify_config_changed(&self) {
        self.wakeup.notify_one();
    }

    pub async fn snapshot(&self) -> SmartRouteSnapshot {
        let config = Config::smart_route().await.data_arc();
        self.build_snapshot(&config)
    }

    fn build_snapshot(&self, config: &ISmartRoute) -> SmartRouteSnapshot {
        let state = self.state.read();
        let subscriptions: Vec<SmartSubscriptionStatus> = config
            .subscriptions
            .iter()
            .map(|sub| {
                state
                    .subscriptions
                    .get(&sub.id)
                    .cloned()
                    .unwrap_or_else(|| SmartSubscriptionStatus {
                        id: sub.id.clone(),
                        name: sub.name.clone(),
                        provider_name: provider_name(&sub.id),
                        enabled: sub.enabled,
                        node_count: 0,
                        updated_at: None,
                        status: if sub.enabled { "empty" } else { "disabled" }.to_owned(),
                        last_error: None,
                    })
            })
            .collect();

        let sites: Vec<SmartSiteStatus> = config
            .sites
            .iter()
            .map(|site| {
                state.sites.get(&site.id).cloned().unwrap_or_else(|| SmartSiteStatus {
                    site_id: site.id.clone(),
                    group_name: site_group_name(&site.id),
                    current_proxy: site.pinned_proxy.clone(),
                    current_subscription: site.pinned_proxy.as_deref().and_then(infer_subscription_from_prefix),
                    current_delay_ms: None,
                    probing: false,
                    last_checked_at: None,
                    last_switched_at: None,
                    next_check_at: None,
                    candidate_count: 0,
                    reachable_count: 0,
                    top_candidates: Vec::new(),
                    last_error: None,
                })
            })
            .collect();

        let next_check_at = sites.iter().filter_map(|s| s.next_check_at).min();

        SmartRouteSnapshot {
            enabled: config.enabled,
            probing_all: state.probing_all,
            total_nodes: state.total_nodes,
            subscriptions,
            sites,
            recent_switches: state.recent_switches.iter().cloned().collect(),
            last_full_check_at: state.last_full_check_at,
            next_check_at,
        }
    }

    pub async fn apply_config(&self, new_config: ISmartRoute) -> Result<ISmartRoute> {
        let validated = new_config.validated()?;
        {
            let _write_lock = Config::lock_config_write().await;
            let draft = Config::smart_route().await;
            let validated_clone = validated.clone();
            draft
                .with_data_modify(move |_| async move {
                    save_smart_route(&validated_clone).await?;
                    Ok::<_, anyhow::Error>((validated_clone, ()))
                })
                .await?;
        }

        CoreManager::global()
            .update_config_checked()
            .await
            .context("failed to apply updated Smart Route config to Mihomo core")?;

        Handle::refresh_clash();
        Handle::notify_smart_route_updated();
        self.notify_config_changed();

        if validated.has_active_routing() {
            AsyncHandler::spawn(|| async {
                tokio::time::sleep(Duration::from_millis(1200)).await;
                let _ = Self::global().probe_all_due(true).await;
            });
        }

        Ok(validated)
    }

    pub async fn pin_site_proxy(&self, site_id: &str, proxy_name: Option<String>) -> Result<SmartRouteSnapshot> {
        let mut config = (**Config::smart_route().await.data_arc()).clone();
        let site = config
            .sites
            .iter_mut()
            .find(|s| s.id == site_id)
            .with_context(|| format!("smart route site \"{site_id}\" not found"))?;

        let group_name = site_group_name(&site.id);
        let site_name = site.name.clone();
        let cleaned = proxy_name.map(|p| p.trim().to_owned()).filter(|p| !p.is_empty());

        if let Some(target_proxy) = cleaned {
            site.auto_switch = false;
            site.pinned_proxy = Some(target_proxy.clone());

            {
                let _write_lock = Config::lock_config_write().await;
                let draft = Config::smart_route().await;
                let to_save = config.clone();
                draft
                    .with_data_modify(move |_| async move {
                        save_smart_route(&to_save).await?;
                        Ok::<_, anyhow::Error>((to_save, ()))
                    })
                    .await?;
            }

            Handle::mihomo()
                .select_node_for_group(&group_name, &target_proxy)
                .await
                .with_context(|| format!("failed to pin [{target_proxy}] for [{group_name}]"))?;

            let now = chrono::Utc::now().timestamp();
            {
                let mut state = self.state.write();
                let entry = state
                    .sites
                    .entry(site_id.to_owned())
                    .or_insert_with(|| SmartSiteStatus {
                        site_id: site_id.to_owned(),
                        group_name: group_name.clone(),
                        current_proxy: None,
                        current_subscription: None,
                        current_delay_ms: None,
                        probing: false,
                        last_checked_at: None,
                        last_switched_at: None,
                        next_check_at: None,
                        candidate_count: 0,
                        reachable_count: 0,
                        top_candidates: Vec::new(),
                        last_error: None,
                    });
                let previous_proxy = entry.current_proxy.clone();
                let previous_delay = entry.current_delay_ms;
                let known_delay = entry
                    .top_candidates
                    .iter()
                    .find(|c| c.proxy_name == target_proxy)
                    .map(|c| c.delay_ms);
                let sub_name = entry
                    .top_candidates
                    .iter()
                    .find(|c| c.proxy_name == target_proxy)
                    .and_then(|c| c.subscription_name.clone())
                    .or_else(|| infer_subscription_from_prefix(&target_proxy));

                entry.current_proxy = Some(target_proxy.clone());
                entry.current_subscription = sub_name.clone();
                entry.current_delay_ms = known_delay;
                entry.last_switched_at = Some(now);

                push_switch_event(
                    &mut state.recent_switches,
                    SmartSwitchEvent {
                        timestamp: now,
                        site_id: site_id.to_owned(),
                        site_name,
                        from_proxy: previous_proxy,
                        from_delay_ms: previous_delay,
                        to_proxy: target_proxy,
                        to_subscription: sub_name,
                        to_delay_ms: known_delay.unwrap_or(0),
                        reason: "pinned".to_owned(),
                    },
                );
            }
            Handle::refresh_clash();
            Handle::notify_smart_route_updated();
            return Ok(self.snapshot().await);
        }

        site.auto_switch = true;
        site.pinned_proxy = None;
        {
            let _write_lock = Config::lock_config_write().await;
            let draft = Config::smart_route().await;
            let to_save = config.clone();
            draft
                .with_data_modify(move |_| async move {
                    save_smart_route(&to_save).await?;
                    Ok::<_, anyhow::Error>((to_save, ()))
                })
                .await?;
        }

        self.probe_single_site(site_id).await?;
        Ok(self.snapshot().await)
    }

    pub async fn refresh_subscriptions(&self, subscription_id: Option<String>) -> Result<SmartRouteSnapshot> {
        let config = Config::smart_route().await.data_arc();
        let targets: Vec<_> = config
            .subscriptions
            .iter()
            .filter(|sub| sub.enabled && subscription_id.as_deref().is_none_or(|id| id == sub.id))
            .cloned()
            .collect();

        for sub in &targets {
            let pname = provider_name(&sub.id);
            if let Err(err) = Handle::mihomo().update_proxy_provider(&pname).await {
                logging!(
                    warn,
                    Type::Core,
                    "SmartRoute failed to refresh provider [{}]: {err}",
                    pname
                );
                let mut state = self.state.write();
                let entry = state
                    .subscriptions
                    .entry(sub.id.clone())
                    .or_insert_with(|| SmartSubscriptionStatus {
                        id: sub.id.clone(),
                        name: sub.name.clone(),
                        provider_name: pname.clone(),
                        enabled: sub.enabled,
                        node_count: 0,
                        updated_at: None,
                        status: "error".to_owned(),
                        last_error: None,
                    });
                entry.status = "error".to_owned();
                entry.last_error = Some(err.to_string());
                drop(state);
            }
        }

        self.sync_provider_metadata(&config).await;
        Handle::notify_smart_route_updated();

        if config.enabled && !config.sites.is_empty() {
            let _ = self.probe_all_due(true).await;
        }
        Ok(self.snapshot().await)
    }

    pub async fn trigger_probe(&self, site_id: Option<String>) -> Result<SmartRouteSnapshot> {
        if let Some(id) = site_id {
            self.probe_single_site(&id).await?;
        } else {
            self.probe_all_due(true).await?;
        }
        Ok(self.snapshot().await)
    }

    async fn scheduler_loop(&self) {
        while !is_resolve_done() {
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        tokio::time::sleep(Duration::from_secs(3)).await;

        let initial_cfg = Config::smart_route().await.data_arc();
        self.sync_provider_metadata(&initial_cfg).await;
        if initial_cfg.enabled && initial_cfg.sites.iter().any(|s| s.enabled) {
            let _ = self.probe_all_due(true).await;
        }

        loop {
            let sleep_duration = self.next_sleep_duration().await;
            tokio::select! {
                () = tokio::time::sleep(sleep_duration) => {
                    let _ = self.probe_all_due(false).await;
                }
                () = self.wakeup.notified() => {
                    let cfg = Config::smart_route().await.data_arc();
                    self.sync_provider_metadata(&cfg).await;
                    Handle::notify_smart_route_updated();
                }
            }
        }
    }

    async fn next_sleep_duration(&self) -> Duration {
        let config = Config::smart_route().await.data_arc();
        if !config.enabled || config.sites.iter().all(|s| !s.enabled) {
            return Duration::from_secs(30);
        }

        let now = chrono::Utc::now().timestamp();
        let state = self.state.read();
        let mut min_wait = config.check_interval_secs.min(60);

        for site in config.sites.iter().filter(|s| s.enabled) {
            if let Some(status) = state.sites.get(&site.id) {
                if let Some(next_at) = status.next_check_at {
                    let remaining = (next_at - now).max(1) as u64;
                    min_wait = min_wait.min(remaining);
                } else {
                    return Duration::from_secs(2);
                }
            } else {
                return Duration::from_secs(2);
            }
        }

        Duration::from_secs(min_wait.max(1))
    }

    async fn sync_provider_metadata(&self, config: &ISmartRoute) {
        let providers = Handle::mihomo().get_proxy_providers().await.ok();
        let (_, sub_statuses, total_nodes) = build_provider_proxy_index(config, providers.as_ref());

        let mut state = self.state.write();
        state.total_nodes = total_nodes;
        for (id, status) in sub_statuses {
            state.subscriptions.insert(id, status);
        }
    }

    async fn probe_all_due(&self, force: bool) -> Result<()> {
        let _guard = self.probe_lock.lock().await;
        let config = Config::smart_route().await.data_arc();
        if !config.enabled {
            return Ok(());
        }

        let now = chrono::Utc::now().timestamp();
        let due_sites: Vec<SmartSiteRule> = {
            let state = self.state.read();
            config
                .sites
                .iter()
                .filter(|site| {
                    if !site.enabled {
                        return false;
                    }
                    if force {
                        return true;
                    }
                    state
                        .sites
                        .get(&site.id)
                        .and_then(|s| s.next_check_at)
                        .is_none_or(|next| now >= next)
                })
                .cloned()
                .collect()
        };

        if due_sites.is_empty() {
            return Ok(());
        }

        {
            let mut state = self.state.write();
            state.probing_all = true;
        }
        Handle::notify_smart_route_updated();

        let proxies_res = Handle::mihomo().get_proxies().await;
        let providers_res = Handle::mihomo().get_proxy_providers().await.ok();
        let (proxy_to_sub, sub_statuses, total_nodes) = build_provider_proxy_index(&config, providers_res.as_ref());

        {
            let mut state = self.state.write();
            state.total_nodes = total_nodes;
            for (id, status) in sub_statuses {
                state.subscriptions.insert(id, status);
            }
        }

        let proxies = match proxies_res {
            Ok(proxies) => proxies,
            Err(err) => {
                logging!(warn, Type::Core, "SmartRoute cannot query mihomo proxies: {err}");
                let mut state = self.state.write();
                state.probing_all = false;
                for site in &due_sites {
                    let interval = config.effective_site_interval_secs(site) as i64;
                    let entry = state.sites.entry(site.id.clone()).or_insert_with(|| SmartSiteStatus {
                        site_id: site.id.clone(),
                        group_name: site_group_name(&site.id),
                        current_proxy: None,
                        current_subscription: None,
                        current_delay_ms: None,
                        probing: false,
                        last_checked_at: None,
                        last_switched_at: None,
                        next_check_at: Some(now + interval),
                        candidate_count: 0,
                        reachable_count: 0,
                        top_candidates: Vec::new(),
                        last_error: None,
                    });
                    entry.probing = false;
                    entry.last_error = Some(err.to_string());
                    entry.next_check_at = Some(now + 15);
                }
                drop(state);
                Handle::notify_smart_route_updated();
                return Ok(());
            }
        };

        for site in &due_sites {
            self.probe_site_with_snapshot(&config, site, &proxies, &proxy_to_sub)
                .await;
        }

        self.ensure_default_group_healthy(&config, &proxies).await;

        {
            let mut state = self.state.write();
            state.probing_all = false;
            if force {
                state.last_full_check_at = Some(chrono::Utc::now().timestamp());
            }
        }
        Handle::notify_smart_route_updated();
        Ok(())
    }

    async fn probe_single_site(&self, site_id: &str) -> Result<()> {
        let _guard = self.probe_lock.lock().await;
        let config = Config::smart_route().await.data_arc();
        let site = config
            .sites
            .iter()
            .find(|s| s.id == site_id)
            .cloned()
            .with_context(|| format!("smart route site \"{site_id}\" not found"))?;

        let proxies = Handle::mihomo()
            .get_proxies()
            .await
            .context("mihomo core is not ready")?;
        let providers = Handle::mihomo().get_proxy_providers().await.ok();
        let (proxy_to_sub, sub_statuses, total_nodes) = build_provider_proxy_index(&config, providers.as_ref());

        {
            let mut state = self.state.write();
            state.total_nodes = total_nodes;
            for (id, status) in sub_statuses {
                state.subscriptions.insert(id, status);
            }
        }

        self.probe_site_with_snapshot(&config, &site, &proxies, &proxy_to_sub)
            .await;
        Handle::notify_smart_route_updated();
        Ok(())
    }

    async fn ensure_default_group_healthy(&self, config: &ISmartRoute, proxies: &Proxies) {
        let Some(default_group) = proxies.proxies.get(DEFAULT_SMART_GROUP) else {
            return;
        };
        if default_group.now.as_deref().is_some_and(|now| !is_builtin_proxy(now)) {
            return;
        }
        let members = default_group.all.as_deref().unwrap_or_default();
        let has_real = members.iter().any(|name| !is_builtin_proxy(name));
        if !has_real {
            return;
        }
        if let Ok(delays) = Handle::mihomo()
            .delay_group(
                DEFAULT_SMART_GROUP,
                "https://www.gstatic.com/generate_204",
                config.timeout_ms,
            )
            .await
            && let Some((best_name, _)) = delays
                .into_iter()
                .filter(|(name, delay)| *delay > 0 && !is_builtin_proxy(name))
                .min_by_key(|(_, delay)| *delay)
        {
            let _ = Handle::mihomo()
                .select_node_for_group(DEFAULT_SMART_GROUP, &best_name)
                .await;
        }
    }

    async fn probe_site_with_snapshot(
        &self,
        config: &ISmartRoute,
        site: &SmartSiteRule,
        proxies: &Proxies,
        proxy_to_sub: &HashMap<String, String>,
    ) {
        let group_name = site_group_name(&site.id);
        let now = chrono::Utc::now().timestamp();
        let interval = config.effective_site_interval_secs(site) as i64;

        {
            let mut state = self.state.write();
            let entry = state.sites.entry(site.id.clone()).or_insert_with(|| SmartSiteStatus {
                site_id: site.id.clone(),
                group_name: group_name.clone(),
                current_proxy: None,
                current_subscription: None,
                current_delay_ms: None,
                probing: true,
                last_checked_at: None,
                last_switched_at: None,
                next_check_at: None,
                candidate_count: 0,
                reachable_count: 0,
                top_candidates: Vec::new(),
                last_error: None,
            });
            entry.probing = true;
            entry.last_error = None;
            drop(state);
        }
        Handle::notify_smart_route_updated();

        let Some(group) = proxies.proxies.get(&group_name) else {
            let mut state = self.state.write();
            if let Some(entry) = state.sites.get_mut(&site.id) {
                entry.probing = false;
                entry.last_checked_at = Some(now);
                entry.next_check_at = Some(now + interval);
                entry.last_error = Some(format!("Mihomo proxy group [{group_name}] is not loaded yet"));
            }
            drop(state);
            return;
        };

        let all_members: Vec<String> = group
            .all
            .as_deref()
            .unwrap_or_default()
            .iter()
            .filter(|name| !is_builtin_proxy(name))
            .cloned()
            .collect();

        let current_proxy = group.now.clone();
        let candidate_count = all_members.len() as u32;

        if all_members.is_empty() {
            let mut state = self.state.write();
            if let Some(entry) = state.sites.get_mut(&site.id) {
                entry.probing = false;
                entry.current_proxy = current_proxy;
                entry.candidate_count = 0;
                entry.reachable_count = 0;
                entry.top_candidates.clear();
                entry.last_checked_at = Some(now);
                entry.next_check_at = Some(now + interval);
                entry.last_error = Some("No proxy nodes available from enabled subscriptions".to_owned());
            }
            drop(state);
            return;
        }

        let delays = self
            .measure_site_delays(
                &group_name,
                &site.test_url,
                config.timeout_ms,
                config.max_concurrency,
                &all_members,
            )
            .await;

        let mut candidates: Vec<SmartCandidate> = delays
            .into_iter()
            .filter(|(name, delay)| *delay > 0 && !is_builtin_proxy(name))
            .map(|(proxy_name, delay_ms)| {
                let subscription_name = proxy_to_sub
                    .get(&proxy_name)
                    .cloned()
                    .or_else(|| infer_subscription_from_prefix(&proxy_name));
                SmartCandidate {
                    proxy_name,
                    subscription_name,
                    delay_ms,
                }
            })
            .collect();

        candidates.sort_by(|a, b| {
            a.delay_ms
                .cmp(&b.delay_ms)
                .then_with(|| a.proxy_name.cmp(&b.proxy_name))
        });

        let reachable_count = candidates.len() as u32;
        let top_candidates: Vec<SmartCandidate> = candidates.iter().take(TOP_CANDIDATES_LIMIT).cloned().collect();
        let checked_at = chrono::Utc::now().timestamp();

        let mut active_proxy = current_proxy.clone();
        let mut active_delay = active_proxy
            .as_deref()
            .and_then(|name| candidates.iter().find(|c| c.proxy_name == name).map(|c| c.delay_ms));
        let mut active_sub = active_proxy.as_deref().and_then(|name| {
            proxy_to_sub
                .get(name)
                .cloned()
                .or_else(|| infer_subscription_from_prefix(name))
        });
        let mut switch_event: Option<SmartSwitchEvent> = None;
        let mut error_msg: Option<String> = None;

        if !site.auto_switch
            && let Some(pinned) = site.pinned_proxy.as_deref()
            && all_members.iter().any(|m| m == pinned)
        {
            if current_proxy.as_deref() != Some(pinned) {
                let _ = Handle::mihomo().select_node_for_group(&group_name, pinned).await;
            }
            active_proxy = Some(pinned.to_owned());
            active_delay = candidates.iter().find(|c| c.proxy_name == pinned).map(|c| c.delay_ms);
            active_sub = proxy_to_sub
                .get(pinned)
                .cloned()
                .or_else(|| infer_subscription_from_prefix(pinned));
        } else if let Some(decision) =
            select_best_candidate(&candidates, current_proxy.as_deref(), config.switch_tolerance_ms)
        {
            if decision.switched {
                match Handle::mihomo()
                    .select_node_for_group(&group_name, &decision.chosen_proxy)
                    .await
                {
                    Ok(()) => {
                        logging!(
                            info,
                            Type::Core,
                            "SmartRoute switched [{}] ({}) -> [{}] ({}ms, reason={})",
                            site.name,
                            group_name,
                            decision.chosen_proxy,
                            decision.chosen_delay_ms,
                            decision.reason
                        );
                        switch_event = Some(SmartSwitchEvent {
                            timestamp: checked_at,
                            site_id: site.id.clone(),
                            site_name: site.name.clone(),
                            from_proxy: current_proxy.filter(|p| !is_builtin_proxy(p)),
                            from_delay_ms: decision.previous_delay_ms,
                            to_proxy: decision.chosen_proxy.clone(),
                            to_subscription: decision.chosen_subscription.clone(),
                            to_delay_ms: decision.chosen_delay_ms,
                            reason: decision.reason.to_owned(),
                        });
                        active_proxy = Some(decision.chosen_proxy);
                        active_delay = Some(decision.chosen_delay_ms);
                        active_sub = decision.chosen_subscription;
                        Handle::refresh_clash();
                    }
                    Err(err) => {
                        error_msg = Some(format!("Failed to switch node: {err}"));
                    }
                }
            } else {
                active_proxy = Some(decision.chosen_proxy);
                active_delay = Some(decision.chosen_delay_ms);
                active_sub = decision.chosen_subscription;
            }
        } else {
            error_msg = Some("All candidate nodes timed out for this URL".to_owned());
        }

        let mut state = self.state.write();
        let entry = state.sites.entry(site.id.clone()).or_insert_with(|| SmartSiteStatus {
            site_id: site.id.clone(),
            group_name,
            current_proxy: None,
            current_subscription: None,
            current_delay_ms: None,
            probing: false,
            last_checked_at: None,
            last_switched_at: None,
            next_check_at: None,
            candidate_count: 0,
            reachable_count: 0,
            top_candidates: Vec::new(),
            last_error: None,
        });
        entry.probing = false;
        entry.current_proxy = active_proxy;
        entry.current_subscription = active_sub;
        entry.current_delay_ms = active_delay;
        entry.last_checked_at = Some(checked_at);
        if switch_event.is_some() {
            entry.last_switched_at = Some(checked_at);
        }
        entry.next_check_at = Some(checked_at + interval);
        entry.candidate_count = candidate_count;
        entry.reachable_count = reachable_count;
        entry.top_candidates = top_candidates;
        entry.last_error = error_msg;

        if let Some(event) = switch_event {
            push_switch_event(&mut state.recent_switches, event);
        }
    }

    async fn measure_site_delays(
        &self,
        group_name: &str,
        test_url: &str,
        timeout_ms: u32,
        max_concurrency: usize,
        members: &[String],
    ) -> HashMap<String, u32> {
        if let Ok(delays) = Handle::mihomo().delay_group(group_name, test_url, timeout_ms).await
            && delays.values().any(|delay| *delay > 0)
        {
            return delays;
        }

        let semaphore = Arc::new(Semaphore::new(max_concurrency.clamp(1, 32)));
        let results = stream::iter(members.iter().cloned())
            .map(|proxy_name| {
                let semaphore = Arc::clone(&semaphore);
                let test_url = test_url.to_owned();
                async move {
                    let Ok(_permit) = semaphore.acquire_owned().await else {
                        return (proxy_name, 0u32);
                    };
                    let delay = Handle::mihomo()
                        .delay_proxy_by_name(&proxy_name, &test_url, timeout_ms)
                        .await
                        .map_or(0, |reply| reply.delay);
                    (proxy_name, delay)
                }
            })
            .buffer_unordered(max_concurrency.clamp(1, 32))
            .collect::<Vec<_>>()
            .await;

        results.into_iter().collect()
    }
}

fn push_switch_event(queue: &mut VecDeque<SmartSwitchEvent>, event: SmartSwitchEvent) {
    queue.push_front(event);
    while queue.len() > MAX_RECENT_SWITCHES {
        queue.pop_back();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cand(name: &str, sub: &str, delay_ms: u32) -> SmartCandidate {
        SmartCandidate {
            proxy_name: name.to_owned(),
            subscription_name: Some(sub.to_owned()),
            delay_ms,
        }
    }

    #[test]
    fn selects_fastest_non_builtin_and_respects_hysteresis() {
        let candidates = vec![
            cand("DIRECT", "builtin", 5),
            cand("[SubA] JP-01", "SubA", 120),
            cand("[SubB] SG-02", "SubB", 95),
        ];

        // Initial selection picks fastest real proxy (ignoring DIRECT)
        let initial = select_best_candidate(&candidates, Some("DIRECT"), 50);
        assert_eq!(initial.as_ref().map(|d| d.chosen_proxy.as_str()), Some("[SubB] SG-02"));
        assert_eq!(initial.as_ref().map(|d| d.switched), Some(true));
        assert_eq!(initial.as_ref().map(|d| d.reason), Some("initial"));

        // Within tolerance (95 + 50 >= 120): stay on current node
        let keep = select_best_candidate(&candidates, Some("[SubA] JP-01"), 50);
        assert_eq!(keep.as_ref().map(|d| d.chosen_proxy.as_str()), Some("[SubA] JP-01"));
        assert_eq!(keep.as_ref().map(|d| d.switched), Some(false));

        // Beats tolerance (95 + 20 < 120): switch to faster node
        let switch = select_best_candidate(&candidates, Some("[SubA] JP-01"), 20);
        assert_eq!(switch.as_ref().map(|d| d.chosen_proxy.as_str()), Some("[SubB] SG-02"));
        assert_eq!(switch.as_ref().map(|d| d.switched), Some(true));
        assert_eq!(switch.as_ref().map(|d| d.reason), Some("faster"));

        // Failover when current node is unreachable
        let failover = select_best_candidate(&candidates, Some("[SubA] Dead-Node"), 50);
        assert_eq!(failover.as_ref().map(|d| d.chosen_proxy.as_str()), Some("[SubB] SG-02"));
        assert_eq!(failover.as_ref().map(|d| d.switched), Some(true));
        assert_eq!(failover.as_ref().map(|d| d.reason), Some("failover"));
    }

    #[test]
    fn infers_subscription_from_prefix() {
        assert_eq!(
            infer_subscription_from_prefix("[Airport A] Tokyo 01"),
            Some("Airport A".to_owned())
        );
        assert_eq!(infer_subscription_from_prefix("Tokyo 01"), None);
    }
}
