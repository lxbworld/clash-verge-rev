use super::{CmdResult, StringifyErr as _};
use crate::{
    config::{Config, ISmartRoute},
    core::smart_route::{SmartRouteEngine, SmartRouteSnapshot},
};

#[tauri::command]
#[specta::specta]
pub async fn get_smart_route_config() -> CmdResult<ISmartRoute> {
    Ok((**Config::smart_route().await.data_arc()).clone())
}

#[tauri::command]
#[specta::specta]
pub async fn save_smart_route_config(config: ISmartRoute) -> CmdResult<ISmartRoute> {
    SmartRouteEngine::global().apply_config(config).await.stringify_err()
}

#[tauri::command]
#[specta::specta]
pub async fn get_smart_route_status() -> CmdResult<SmartRouteSnapshot> {
    Ok(SmartRouteEngine::global().snapshot().await)
}

#[tauri::command]
#[specta::specta]
pub async fn trigger_smart_route_probe(site_id: Option<String>) -> CmdResult<SmartRouteSnapshot> {
    SmartRouteEngine::global().trigger_probe(site_id).await.stringify_err()
}

#[tauri::command]
#[specta::specta]
pub async fn pin_smart_route_site_proxy(site_id: String, proxy_name: Option<String>) -> CmdResult<SmartRouteSnapshot> {
    SmartRouteEngine::global()
        .pin_site_proxy(&site_id, proxy_name)
        .await
        .stringify_err()
}

#[tauri::command]
#[specta::specta]
pub async fn refresh_smart_route_subscriptions(subscription_id: Option<String>) -> CmdResult<SmartRouteSnapshot> {
    SmartRouteEngine::global()
        .refresh_subscriptions(subscription_id)
        .await
        .stringify_err()
}
