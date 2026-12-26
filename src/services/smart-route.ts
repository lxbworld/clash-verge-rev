export type {
  ISmartRoute_Serialize as SmartRouteConfig,
  SmartRouteSnapshot_Serialize as SmartRouteSnapshot,
  SmartSiteRule_Serialize as SmartSiteRule,
  SmartSiteStatus_Serialize as SmartSiteStatus,
  SmartSubscription_Serialize as SmartSubscription,
  SmartSubscriptionStatus_Serialize as SmartSubscriptionStatus,
  SmartSwitchEvent_Serialize as SmartSwitchEvent,
} from './bindings'

export {
  getSmartRouteConfig,
  getSmartRouteStatus,
  pinSmartRouteSiteProxy,
  refreshSmartRouteSubscriptions,
  saveSmartRouteConfig,
  triggerSmartRouteProbe,
} from './cmds'
