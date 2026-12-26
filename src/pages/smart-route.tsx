import {
  AddRounded,
  AutoAwesomeRounded,
  CloudDownloadRounded,
  LanguageRounded,
  RadarRounded,
  RefreshRounded,
  ScheduleRounded,
  SpeedRounded,
  TuneRounded,
} from '@mui/icons-material'
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { useEffect, useState } from 'react'

import { BasePage } from '@/components/base'
import { getSubscriptionColor } from '@/components/smart-route/presets'
import { SiteCard } from '@/components/smart-route/site-card'
import { SiteDialog } from '@/components/smart-route/site-dialog'
import { SubscriptionDialog } from '@/components/smart-route/subscription-dialog'
import { SwitchLogPanel } from '@/components/smart-route/switch-log-panel'
import { useSmartRoute } from '@/hooks/use-smart-route'
import { useSystemProxyState } from '@/hooks/use-system-proxy-state'
import { useVerge } from '@/hooks/use-verge'
import { showNotice } from '@/services/notice-service'
import type {
  SmartRouteConfig,
  SmartSiteRule,
  SmartSubscription,
} from '@/services/smart-route'

const INTERVAL_OPTIONS = [
  { label: '30 秒', value: 30 },
  { label: '1 分钟', value: 60 },
  { label: '3 分钟', value: 180 },
  { label: '5 分钟', value: 300 },
  { label: '10 分钟', value: 600 },
  { label: '30 分钟', value: 1800 },
]

const TOLERANCE_OPTIONS = [
  { label: '灵敏 (20ms)', value: 20 },
  { label: '均衡 (50ms)', value: 50 },
  { label: '稳定 (100ms)', value: 100 },
  { label: '极稳 (200ms)', value: 200 },
]

const TIMEOUT_OPTIONS = [
  { label: '3 秒', value: 3000 },
  { label: '5 秒', value: 5000 },
  { label: '8 秒', value: 8000 },
]

const formatCountdown = (
  targetUnix: number | null | undefined,
  now: number,
) => {
  if (!targetUnix) return '--'
  const diff = Math.max(0, targetUnix - now)
  if (diff === 0) return '即将检测'
  const mins = Math.floor(diff / 60)
  const secs = diff % 60
  return mins > 0
    ? `${mins}分 ${secs.toString().padStart(2, '0')}秒`
    : `${secs}秒`
}

const DEFAULT_CONFIG: SmartRouteConfig = {
  enabled: true,
  checkIntervalSecs: 300,
  timeoutMs: 5000,
  switchToleranceMs: 50,
  maxConcurrency: 12,
  includeActiveProfileProxies: true,
  subscriptions: [],
  sites: [],
}

const SmartRoutePage = () => {
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const { config, status, saveConfig, probe, pinProxy, refreshSubs } =
    useSmartRoute()
  const { indicator: sysProxyEnabled, toggleSystemProxy } =
    useSystemProxyState()
  const { verge, patchVerge } = useVerge()

  const activeConfig = config ?? DEFAULT_CONFIG

  const [subDialogOpen, setSubDialogOpen] = useState(false)
  const [siteDialogOpen, setSiteDialogOpen] = useState(false)
  const [editingSite, setEditingSite] = useState<SmartSiteRule | null>(null)
  const [saving, setSaving] = useState(false)
  const [probingAll, setProbingAll] = useState(false)
  const [refreshingAllSubs, setRefreshingAllSubs] = useState(false)
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000))

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])

  const siteStatusMap = new Map(
    (status?.sites ?? []).map((item) => [item.siteId, item]),
  )

  const enabledSubsCount = activeConfig.subscriptions.filter(
    (s) => s.enabled,
  ).length
  const enabledSitesCount = activeConfig.sites.filter((s) => s.enabled).length

  const updateConfig = async (
    next: SmartRouteConfig,
    successMessage?: string,
  ) => {
    setSaving(true)
    try {
      await saveConfig(next)
      if (successMessage) {
        showNotice.success(successMessage)
      }
    } catch (err) {
      showNotice.error(err instanceof Error ? err.message : String(err))
      throw err
    } finally {
      setSaving(false)
    }
  }

  const handleSaveSubscriptions = async (subs: SmartSubscription[]) => {
    await updateConfig(
      { ...activeConfig, subscriptions: subs },
      '订阅源已更新并同步至 Mihomo 内核',
    )
  }

  const handleSaveSite = async (site: SmartSiteRule) => {
    const exists = activeConfig.sites.some((item) => item.id === site.id)
    const nextSites = exists
      ? activeConfig.sites.map((item) => (item.id === site.id ? site : item))
      : [...activeConfig.sites, site]
    await updateConfig(
      { ...activeConfig, sites: nextSites },
      exists
        ? `已更新 ${site.name} 规则`
        : `已添加 ${site.name}，即将自动测速选优`,
    )
  }

  const handleToggleSiteEnabled = async (site: SmartSiteRule) => {
    const nextSites = activeConfig.sites.map((item) =>
      item.id === site.id ? { ...item, enabled: !item.enabled } : item,
    )
    await updateConfig({ ...activeConfig, sites: nextSites })
  }

  const handleDeleteSite = async (site: SmartSiteRule) => {
    const nextSites = activeConfig.sites.filter((item) => item.id !== site.id)
    await updateConfig(
      { ...activeConfig, sites: nextSites },
      `已删除 ${site.name}`,
    )
  }

  const handleProbeAll = async () => {
    setProbingAll(true)
    try {
      await probe(null)
      showNotice.success('已完成全部网址的节点测速与最优切换')
    } catch (err) {
      showNotice.error(err instanceof Error ? err.message : String(err))
    } finally {
      setProbingAll(false)
    }
  }

  const handleProbeSingle = async (siteId: string) => {
    try {
      await probe(siteId)
    } catch (err) {
      showNotice.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handlePinProxy = async (siteId: string, proxyName: string | null) => {
    try {
      await pinProxy(siteId, proxyName)
      showNotice.success(
        proxyName ? '已手动固定出口节点' : '已恢复该网址的自动选优模式',
      )
    } catch (err) {
      showNotice.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRefreshAllSubs = async () => {
    setRefreshingAllSubs(true)
    try {
      await refreshSubs(null)
      showNotice.success('已拉取全部启用订阅的最新节点')
    } catch (err) {
      showNotice.error(err instanceof Error ? err.message : String(err))
    } finally {
      setRefreshingAllSubs(false)
    }
  }

  const handleToggleSysProxy = async () => {
    try {
      await toggleSystemProxy(!sysProxyEnabled)
    } catch (err) {
      showNotice.error(err instanceof Error ? err.message : String(err))
    }
  }

  const handleToggleTun = async () => {
    try {
      await patchVerge({ enable_tun_mode: !verge?.enable_tun_mode })
    } catch (err) {
      showNotice.error(err instanceof Error ? err.message : String(err))
    }
  }

  const isProbingNow = probingAll || Boolean(status?.probingAll)

  return (
    <BasePage
      title={
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <AutoAwesomeRounded color="primary" />
          <span>智能分流中心</span>
        </Stack>
      }
      header={
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Chip
            size="small"
            clickable
            onClick={() => {
              void handleToggleSysProxy()
            }}
            label={sysProxyEnabled ? '系统代理：已开启' : '系统代理：未开启'}
            color={sysProxyEnabled ? 'success' : 'default'}
            variant={sysProxyEnabled ? 'filled' : 'outlined'}
            sx={{ fontWeight: 600 }}
          />
          <Chip
            size="small"
            clickable
            onClick={() => {
              void handleToggleTun()
            }}
            label={verge?.enable_tun_mode ? 'TUN：已开启' : 'TUN：关闭'}
            color={verge?.enable_tun_mode ? 'info' : 'default'}
            variant={verge?.enable_tun_mode ? 'filled' : 'outlined'}
            sx={{ fontWeight: 600 }}
          />
          <FormControlLabel
            control={
              <Switch
                size="small"
                checked={activeConfig.enabled}
                disabled={saving}
                onChange={(_, checked) => {
                  void updateConfig(
                    { ...activeConfig, enabled: checked },
                    checked ? '已启用多订阅智能选优' : '已暂停多订阅智能选优',
                  )
                }}
              />
            }
            label={
              <Typography variant="caption" sx={{ fontWeight: 700 }}>
                自动调度
              </Typography>
            }
            sx={{ ml: 0.5, mr: 0 }}
          />
        </Stack>
      }
    >
      <Stack spacing={2.25} sx={{ p: 1.5, pb: 4 }}>
        {/* Hero Overview Panel */}
        <Box
          sx={{
            p: 2.5,
            borderRadius: 3.5,
            position: 'relative',
            overflow: 'hidden',
            color: isDark ? '#F8FAFC' : '#0F172A',
            border: `1px solid ${alpha(theme.palette.primary.main, isDark ? 0.28 : 0.2)}`,
            background: isDark
              ? `linear-gradient(135deg, ${alpha('#312E81', 0.45)} 0%, ${alpha('#0F172A', 0.96)} 55%, ${alpha('#0E7490', 0.3)} 100%)`
              : `linear-gradient(135deg, ${alpha('#EEF2FF', 0.95)} 0%, #FFFFFF 55%, ${alpha('#E0F2FE', 0.85)} 100%)`,
          }}
        >
          <Grid container spacing={2} sx={{ alignItems: 'center' }}>
            <Grid size={{ xs: 12, lg: 5 }}>
              <Stack spacing={0.75}>
                <Typography variant="h6" sx={{ fontWeight: 800 }}>
                  多订阅聚合 · 每网址独立最优代理
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  自动聚合你提供的多个 VPN
                  订阅链接，按设定周期为每个目标网址实测延迟并无感切换至最快可达节点。
                </Typography>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, pt: 1 }}>
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={
                      isProbingNow ? (
                        <CircularProgress size={15} color="inherit" />
                      ) : (
                        <RadarRounded />
                      )
                    }
                    disabled={
                      isProbingNow ||
                      saving ||
                      !activeConfig.enabled ||
                      enabledSitesCount === 0
                    }
                    onClick={() => {
                      void handleProbeAll()
                    }}
                    sx={{ borderRadius: 2, fontWeight: 700, px: 2 }}
                  >
                    {isProbingNow ? '正在测速择优…' : '立即检测全部'}
                  </Button>

                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<AddRounded />}
                    onClick={() => {
                      setEditingSite(null)
                      setSiteDialogOpen(true)
                    }}
                    sx={{ borderRadius: 2, fontWeight: 700 }}
                  >
                    添加网址
                  </Button>

                  <Button
                    variant="outlined"
                    size="small"
                    color="secondary"
                    startIcon={<CloudDownloadRounded />}
                    onClick={() => setSubDialogOpen(true)}
                    sx={{ borderRadius: 2, fontWeight: 700 }}
                  >
                    订阅源 ({enabledSubsCount})
                  </Button>
                </Stack>
              </Stack>
            </Grid>

            <Grid size={{ xs: 12, lg: 7 }}>
              <Grid container spacing={1.5}>
                {[
                  {
                    icon: <CloudDownloadRounded fontSize="small" />,
                    label: '聚合订阅源',
                    value: `${enabledSubsCount} / ${activeConfig.subscriptions.length}`,
                    hint: '同时在线',
                    accent: '#6366F1',
                  },
                  {
                    icon: <SpeedRounded fontSize="small" />,
                    label: '聚合节点池',
                    value: `${status?.totalNodes ?? 0}`,
                    hint: '全部订阅节点',
                    accent: '#0EA5E9',
                  },
                  {
                    icon: <LanguageRounded fontSize="small" />,
                    label: '托管网址',
                    value: `${enabledSitesCount}`,
                    hint: '独立自动切换',
                    accent: '#10B981',
                  },
                  {
                    icon: <ScheduleRounded fontSize="small" />,
                    label: '下次自动检测',
                    value: activeConfig.enabled
                      ? formatCountdown(status?.nextCheckAt, nowSec)
                      : '已暂停',
                    hint: `周期 ${activeConfig.checkIntervalSecs}s`,
                    accent: '#F59E0B',
                  },
                ].map((stat) => (
                  <Grid key={stat.label} size={{ xs: 6, sm: 3 }}>
                    <Box
                      sx={{
                        p: 1.5,
                        height: '100%',
                        borderRadius: 2.5,
                        bgcolor: isDark
                          ? alpha('#0F172A', 0.65)
                          : alpha('#FFFFFF', 0.86),
                        border: `1px solid ${alpha(stat.accent, 0.25)}`,
                      }}
                    >
                      <Stack
                        direction="row"
                        spacing={0.6}
                        sx={{
                          alignItems: 'center',
                          color: stat.accent,
                          mb: 0.5,
                        }}
                      >
                        {stat.icon}
                        <Typography variant="caption" sx={{ fontWeight: 700 }}>
                          {stat.label}
                        </Typography>
                      </Stack>
                      <Typography
                        variant="h6"
                        sx={{
                          fontWeight: 800,
                          lineHeight: 1.2,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {stat.value}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {stat.hint}
                      </Typography>
                    </Box>
                  </Grid>
                ))}
              </Grid>
            </Grid>
          </Grid>
        </Box>

        {/* Subscription Strip & Strategy Bar */}
        <Box
          sx={{
            p: 1.75,
            borderRadius: 3,
            border: `1px solid ${theme.palette.divider}`,
            bgcolor: isDark ? '#151E32' : '#FFFFFF',
          }}
        >
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={1.5}
            sx={{
              alignItems: { xs: 'stretch', md: 'center' },
              justifyContent: 'space-between',
            }}
          >
            {/* Active Subscriptions Pills */}
            <Stack
              direction="row"
              sx={{
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 0.85,
                flex: 1,
              }}
            >
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ fontWeight: 700, mr: 0.5 }}
              >
                订阅池：
              </Typography>
              {activeConfig.subscriptions.length === 0 ? (
                <Button
                  size="small"
                  variant="text"
                  onClick={() => setSubDialogOpen(true)}
                  sx={{ py: 0, fontWeight: 700 }}
                >
                  + 点击添加多个 VPN 订阅链接
                </Button>
              ) : (
                activeConfig.subscriptions.map((sub) => {
                  const st = status?.subscriptions.find((s) => s.id === sub.id)
                  const color = getSubscriptionColor(sub.name)
                  return (
                    <Chip
                      key={sub.id}
                      size="small"
                      clickable
                      onClick={() => setSubDialogOpen(true)}
                      label={`${sub.name}${st ? ` · ${st.nodeCount}` : ''}`}
                      sx={{
                        fontWeight: 700,
                        opacity: sub.enabled ? 1 : 0.45,
                        bgcolor: alpha(color, 0.14),
                        color,
                        border: `1px solid ${alpha(color, 0.3)}`,
                      }}
                    />
                  )
                })
              )}
              {enabledSubsCount > 0 && (
                <Tooltip title="立即拉取更新全部订阅节点">
                  <span>
                    <Button
                      size="small"
                      variant="text"
                      disabled={refreshingAllSubs}
                      startIcon={
                        refreshingAllSubs ? (
                          <CircularProgress size={13} />
                        ) : (
                          <RefreshRounded fontSize="small" />
                        )
                      }
                      onClick={() => {
                        void handleRefreshAllSubs()
                      }}
                      sx={{ minHeight: 26, py: 0, fontSize: 12 }}
                    >
                      刷新订阅
                    </Button>
                  </span>
                </Tooltip>
              )}
            </Stack>

            {/* Timing & Strategy Controls */}
            <Stack
              direction="row"
              spacing={1}
              sx={{ alignItems: 'center', flexWrap: 'wrap' }}
            >
              <TuneRounded fontSize="small" color="action" />
              <FormControl size="small" sx={{ minWidth: 108 }}>
                <InputLabel>检测周期</InputLabel>
                <Select
                  label="检测周期"
                  value={activeConfig.checkIntervalSecs}
                  disabled={saving}
                  onChange={(e) => {
                    void updateConfig({
                      ...activeConfig,
                      checkIntervalSecs: Number(e.target.value),
                    })
                  }}
                >
                  {INTERVAL_OPTIONS.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl size="small" sx={{ minWidth: 118 }}>
                <InputLabel>防抖阈值</InputLabel>
                <Select
                  label="防抖阈值"
                  value={activeConfig.switchToleranceMs}
                  disabled={saving}
                  onChange={(e) => {
                    void updateConfig({
                      ...activeConfig,
                      switchToleranceMs: Number(e.target.value),
                    })
                  }}
                >
                  {TOLERANCE_OPTIONS.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl size="small" sx={{ minWidth: 92 }}>
                <InputLabel>超时</InputLabel>
                <Select
                  label="超时"
                  value={activeConfig.timeoutMs}
                  disabled={saving}
                  onChange={(e) => {
                    void updateConfig({
                      ...activeConfig,
                      timeoutMs: Number(e.target.value),
                    })
                  }}
                >
                  {TIMEOUT_OPTIONS.map((opt) => (
                    <MenuItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Stack>
          </Stack>
        </Box>

        {/* Per-Site Smart Cards Grid or Onboarding */}
        {activeConfig.sites.length === 0 ? (
          <Box
            sx={{
              p: 5,
              borderRadius: 3.5,
              textAlign: 'center',
              border: `1px dashed ${alpha(theme.palette.primary.main, 0.35)}`,
              bgcolor: isDark ? alpha('#151E32', 0.7) : alpha('#FFFFFF', 0.85),
            }}
          >
            <AutoAwesomeRounded
              sx={{ fontSize: 44, color: 'primary.main', mb: 1 }}
            />
            <Typography variant="h6" sx={{ fontWeight: 700, mb: 0.75 }}>
              开始配置你的智能网址选优
            </Typography>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ maxWidth: 520, mx: 'auto', mb: 2.5 }}
            >
              只需两步：① 粘贴你的多个 VPN 订阅链接；②
              添加需要自动选优的网址（如 ChatGPT、GitHub、YouTube
              或任意自定义网站）。后台将持续为你自动切换最优代理。
            </Typography>
            <Stack
              direction="row"
              spacing={1.5}
              sx={{ justifyContent: 'center', flexWrap: 'wrap' }}
            >
              <Button
                variant={enabledSubsCount === 0 ? 'contained' : 'outlined'}
                startIcon={<CloudDownloadRounded />}
                onClick={() => setSubDialogOpen(true)}
              >
                第 1 步：添加 VPN 订阅 ({enabledSubsCount})
              </Button>
              <Button
                variant={enabledSubsCount > 0 ? 'contained' : 'outlined'}
                startIcon={<AddRounded />}
                onClick={() => {
                  setEditingSite(null)
                  setSiteDialogOpen(true)
                }}
              >
                第 2 步：添加自定义网址
              </Button>
            </Stack>
          </Box>
        ) : (
          <Grid container spacing={2}>
            {activeConfig.sites.map((site) => (
              <Grid key={site.id} size={{ xs: 12, md: 6, xl: 4 }}>
                <SiteCard
                  site={site}
                  status={siteStatusMap.get(site.id)}
                  busy={saving}
                  onProbe={handleProbeSingle}
                  onPinProxy={handlePinProxy}
                  onToggleEnabled={handleToggleSiteEnabled}
                  onEdit={(target) => {
                    setEditingSite(target)
                    setSiteDialogOpen(true)
                  }}
                  onDelete={handleDeleteSite}
                />
              </Grid>
            ))}
          </Grid>
        )}

        {/* Recent Auto-Switch Activity */}
        <SwitchLogPanel events={status?.recentSwitches ?? []} />
      </Stack>

      {subDialogOpen && (
        <SubscriptionDialog
          open={subDialogOpen}
          subscriptions={activeConfig.subscriptions}
          statuses={status?.subscriptions ?? []}
          saving={saving}
          onClose={() => setSubDialogOpen(false)}
          onSave={handleSaveSubscriptions}
          onRefreshOne={async (id) => {
            await refreshSubs(id)
            showNotice.success('订阅已刷新')
          }}
        />
      )}

      {siteDialogOpen && (
        <SiteDialog
          open={siteDialogOpen}
          initialSite={editingSite}
          saving={saving}
          onClose={() => {
            setSiteDialogOpen(false)
            setEditingSite(null)
          }}
          onSave={handleSaveSite}
        />
      )}
    </BasePage>
  )
}

export default SmartRoutePage
