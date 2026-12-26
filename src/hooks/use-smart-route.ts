import useSWR from 'swr'

import {
  getSmartRouteConfig,
  getSmartRouteStatus,
  pinSmartRouteSiteProxy,
  refreshSmartRouteSubscriptions,
  saveSmartRouteConfig,
  triggerSmartRouteProbe,
  type SmartRouteConfig,
  type SmartRouteSnapshot,
} from '@/services/smart-route'

export const useSmartRoute = () => {
  const {
    data: config,
    isLoading: configLoading,
    mutate: mutateConfig,
  } = useSWR<SmartRouteConfig>('getSmartRouteConfig', getSmartRouteConfig, {
    revalidateOnFocus: false,
  })

  const {
    data: status,
    isLoading: statusLoading,
    mutate: mutateStatus,
  } = useSWR<SmartRouteSnapshot>('getSmartRouteStatus', getSmartRouteStatus, {
    revalidateOnFocus: true,
    refreshInterval: 15_000,
  })

  const saveConfig = async (next: SmartRouteConfig) => {
    const saved = await saveSmartRouteConfig(next)
    await mutateConfig(saved, { revalidate: false })
    await mutateStatus()
    return saved
  }

  const probe = async (siteId: string | null = null) => {
    const snapshot = await triggerSmartRouteProbe(siteId)
    await mutateStatus(snapshot, { revalidate: false })
    return snapshot
  }

  const pinProxy = async (siteId: string, proxyName: string | null) => {
    const snapshot = await pinSmartRouteSiteProxy(siteId, proxyName)
    await Promise.all([
      mutateStatus(snapshot, { revalidate: false }),
      mutateConfig(),
    ])
    return snapshot
  }

  const refreshSubs = async (subscriptionId: string | null = null) => {
    const snapshot = await refreshSmartRouteSubscriptions(subscriptionId)
    await mutateStatus(snapshot, { revalidate: false })
    return snapshot
  }

  return {
    config,
    status,
    isLoading: configLoading || statusLoading,
    saveConfig,
    probe,
    pinProxy,
    refreshSubs,
    mutateConfig,
    mutateStatus,
  }
}
