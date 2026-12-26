import {
  AutoAwesomeRounded,
  DeleteOutlineRounded,
  EditOutlined,
  ExpandLessRounded,
  ExpandMoreRounded,
  PushPinOutlined,
  PushPinRounded,
  RadarRounded,
} from '@mui/icons-material'
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  Collapse,
  IconButton,
  LinearProgress,
  Stack,
  Switch,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import dayjs from 'dayjs'
import { useState } from 'react'

import type { SmartSiteRule, SmartSiteStatus } from '@/services/smart-route'

import {
  formatDelayLevel,
  getSubscriptionColor,
  stripSubscriptionPrefix,
} from './presets'

interface SiteCardProps {
  site: SmartSiteRule
  status?: SmartSiteStatus
  busy: boolean
  onProbe: (siteId: string) => Promise<void>
  onPinProxy: (siteId: string, proxyName: string | null) => Promise<void>
  onToggleEnabled: (site: SmartSiteRule) => Promise<void>
  onEdit: (site: SmartSiteRule) => void
  onDelete: (site: SmartSiteRule) => Promise<void>
}

export const SiteCard = ({
  site,
  status,
  busy,
  onProbe,
  onPinProxy,
  onToggleEnabled,
  onEdit,
  onDelete,
}: SiteCardProps) => {
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const [expanded, setExpanded] = useState(false)

  const probing = status?.probing ?? false
  const delayLevel = formatDelayLevel(status?.currentDelayMs)
  const delayColor =
    delayLevel === 'good'
      ? theme.palette.success.main
      : delayLevel === 'medium'
        ? theme.palette.warning.main
        : delayLevel === 'slow'
          ? theme.palette.error.main
          : theme.palette.text.secondary

  const subColor = status?.currentSubscription
    ? getSubscriptionColor(status.currentSubscription)
    : theme.palette.primary.main

  const displayProxyName = status?.currentProxy
    ? stripSubscriptionPrefix(status.currentProxy, status.currentSubscription)
    : null

  const maxCandidateDelay = Math.max(
    ...(status?.topCandidates.map((c) => c.delayMs) ?? [300]),
    300,
  )

  return (
    <Box
      sx={{
        position: 'relative',
        borderRadius: 3,
        overflow: 'hidden',
        border: `1px solid ${
          site.enabled
            ? alpha(isDark ? '#94A3B8' : '#CBD5E1', isDark ? 0.16 : 0.7)
            : theme.palette.divider
        }`,
        bgcolor: isDark ? '#151E32' : '#FFFFFF',
        opacity: site.enabled ? 1 : 0.62,
        transition: 'border-color 0.2s, transform 0.2s, box-shadow 0.2s',
        '&:hover': {
          borderColor: alpha(theme.palette.primary.main, 0.45),
          boxShadow: isDark
            ? `0 10px 28px ${alpha('#000000', 0.35)}`
            : `0 10px 24px ${alpha('#0F172A', 0.08)}`,
        },
      }}
    >
      {probing && (
        <LinearProgress
          sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 3,
          }}
        />
      )}

      <Box sx={{ p: 2.25 }}>
        {/* Header Row */}
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            mb: 1.75,
          }}
        >
          <Stack
            direction="row"
            spacing={1.25}
            sx={{ alignItems: 'center', minWidth: 0 }}
          >
            <Box
              sx={{
                width: 38,
                height: 38,
                borderRadius: 2.25,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 16,
                color: '#FFFFFF',
                background: `linear-gradient(135deg, ${theme.palette.primary.main}, ${theme.palette.secondary.main})`,
                flexShrink: 0,
              }}
            >
              {site.name.slice(0, 1).toUpperCase()}
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Stack
                direction="row"
                spacing={0.75}
                sx={{ alignItems: 'center' }}
              >
                <Typography
                  variant="subtitle1"
                  sx={{
                    fontWeight: 700,
                    lineHeight: 1.25,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {site.name}
                </Typography>
                <Chip
                  size="small"
                  icon={
                    site.autoSwitch ? (
                      <AutoAwesomeRounded
                        sx={{ fontSize: '13px !important' }}
                      />
                    ) : (
                      <PushPinRounded sx={{ fontSize: '13px !important' }} />
                    )
                  }
                  label={site.autoSwitch ? '自动最优' : '手动固定'}
                  sx={{
                    height: 20,
                    fontSize: 11,
                    fontWeight: 600,
                    bgcolor: site.autoSwitch
                      ? alpha(theme.palette.primary.main, 0.14)
                      : alpha(theme.palette.warning.main, 0.16),
                    color: site.autoSwitch
                      ? theme.palette.primary.main
                      : theme.palette.warning.main,
                  }}
                />
              </Stack>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{
                  display: 'block',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {site.testUrl}
              </Typography>
            </Box>
          </Stack>

          <Switch
            size="small"
            checked={site.enabled}
            disabled={busy}
            onChange={() => {
              void onToggleEnabled(site)
            }}
          />
        </Stack>

        {/* Active Proxy Showcase */}
        <Box
          sx={{
            p: 1.5,
            mb: 1.5,
            borderRadius: 2.25,
            bgcolor: isDark ? alpha('#0B1120', 0.65) : alpha('#F1F5F9', 0.85),
            border: `1px solid ${alpha(delayColor, 0.22)}`,
          }}
        >
          <Stack
            direction="row"
            spacing={1.5}
            sx={{ alignItems: 'center', justifyContent: 'space-between' }}
          >
            <Box sx={{ minWidth: 0, flex: 1 }}>
              <Stack
                direction="row"
                spacing={0.75}
                sx={{ alignItems: 'center', mb: 0.4 }}
              >
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ fontWeight: 600 }}
                >
                  当前出口节点
                </Typography>
                {status?.currentSubscription && (
                  <Chip
                    size="small"
                    label={status.currentSubscription}
                    sx={{
                      height: 18,
                      fontSize: 10.5,
                      fontWeight: 700,
                      bgcolor: alpha(subColor, 0.16),
                      color: subColor,
                    }}
                  />
                )}
              </Stack>
              <Typography
                variant="body2"
                sx={{
                  fontWeight: 700,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={status?.currentProxy ?? undefined}
              >
                {displayProxyName ?? (probing ? '正在检测节点…' : '等待检测')}
              </Typography>
            </Box>

            <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
              {probing ? (
                <CircularProgress size={20} />
              ) : status?.currentDelayMs ? (
                <Typography
                  sx={{
                    fontWeight: 800,
                    fontSize: 20,
                    lineHeight: 1.1,
                    color: delayColor,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {status.currentDelayMs}
                  <Typography
                    component="span"
                    sx={{ fontSize: 11, fontWeight: 600, ml: 0.35 }}
                  >
                    ms
                  </Typography>
                </Typography>
              ) : (
                <Chip
                  size="small"
                  label={status?.lastError ? '超时' : '未测'}
                  color={status?.lastError ? 'error' : 'default'}
                  variant="outlined"
                  sx={{ height: 22, fontWeight: 600 }}
                />
              )}
            </Box>
          </Stack>

          {status?.lastError && (
            <Typography
              variant="caption"
              color="error.main"
              sx={{ display: 'block', mt: 0.75 }}
            >
              {status.lastError}
            </Typography>
          )}
        </Box>

        {/* Matched Domains */}
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.6, mb: 1.5 }}>
          {site.domains.slice(0, 4).map((domain) => (
            <Chip
              key={domain}
              size="small"
              label={domain}
              sx={{
                height: 20,
                fontSize: 11,
                fontFamily: 'monospace',
                bgcolor: isDark
                  ? alpha('#334155', 0.45)
                  : alpha('#E2E8F0', 0.7),
              }}
            />
          ))}
          {site.domains.length > 4 && (
            <Chip
              size="small"
              label={`+${site.domains.length - 4}`}
              sx={{ height: 20, fontSize: 11 }}
            />
          )}
        </Stack>

        {/* Footer Meta & Actions */}
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Typography variant="caption" color="text.secondary">
            {status && status.candidateCount > 0
              ? `可达 ${status.reachableCount}/${status.candidateCount}`
              : '未探测'}
            {status?.lastCheckedAt
              ? ` · ${dayjs.unix(status.lastCheckedAt).fromNow()}`
              : ''}
          </Typography>

          <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center' }}>
            <Tooltip title="立即针对该网址测速并优选">
              <span>
                <IconButton
                  size="small"
                  color="primary"
                  disabled={!site.enabled || probing || busy}
                  onClick={() => {
                    void onProbe(site.id)
                  }}
                >
                  <RadarRounded fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>

            <Tooltip title="编辑网址规则">
              <IconButton size="small" onClick={() => onEdit(site)}>
                <EditOutlined fontSize="small" />
              </IconButton>
            </Tooltip>

            <Tooltip title="删除规则">
              <IconButton
                size="small"
                color="error"
                disabled={busy}
                onClick={() => {
                  void onDelete(site)
                }}
              >
                <DeleteOutlineRounded fontSize="small" />
              </IconButton>
            </Tooltip>

            <Tooltip title={expanded ? '收起候选节点排行' : '查看候选节点排行'}>
              <IconButton
                size="small"
                onClick={() => setExpanded((prev) => !prev)}
              >
                {expanded ? (
                  <ExpandLessRounded fontSize="small" />
                ) : (
                  <ExpandMoreRounded fontSize="small" />
                )}
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
      </Box>

      {/* Expandable Top Candidates Ranking */}
      <Collapse in={expanded}>
        <Box
          sx={{
            px: 2.25,
            py: 1.5,
            borderTop: `1px solid ${theme.palette.divider}`,
            bgcolor: isDark ? alpha('#0B1120', 0.45) : alpha('#F8FAFC', 0.9),
          }}
        >
          <Stack
            direction="row"
            sx={{
              alignItems: 'center',
              justifyContent: 'space-between',
              mb: 1,
            }}
          >
            <Typography variant="caption" sx={{ fontWeight: 700 }}>
              最优候选节点排行（Top {status?.topCandidates.length ?? 0}）
            </Typography>
            {!site.autoSwitch && (
              <Button
                size="small"
                variant="text"
                startIcon={<AutoAwesomeRounded fontSize="small" />}
                onClick={() => {
                  void onPinProxy(site.id, null)
                }}
                sx={{ py: 0, minHeight: 24, fontSize: 12 }}
              >
                恢复自动切换
              </Button>
            )}
          </Stack>

          {!status || status.topCandidates.length === 0 ? (
            <Typography variant="caption" color="text.secondary">
              点击雷达图标开始测速，这里将展示各订阅下最快的候选节点。
            </Typography>
          ) : (
            <Stack spacing={0.85}>
              {status.topCandidates.map((cand) => {
                const isSelected = status.currentProxy === cand.proxyName
                const isPinned =
                  !site.autoSwitch && site.pinnedProxy === cand.proxyName
                const pct = Math.min(
                  100,
                  Math.max(
                    12,
                    Math.round((cand.delayMs / maxCandidateDelay) * 100),
                  ),
                )
                const candLevel = formatDelayLevel(cand.delayMs)
                const barColor =
                  candLevel === 'good'
                    ? theme.palette.success.main
                    : candLevel === 'medium'
                      ? theme.palette.warning.main
                      : theme.palette.error.main
                const badgeColor = cand.subscriptionName
                  ? getSubscriptionColor(cand.subscriptionName)
                  : theme.palette.primary.main

                return (
                  <Box
                    key={cand.proxyName}
                    sx={{
                      p: 0.9,
                      borderRadius: 1.5,
                      border: `1px solid ${
                        isSelected
                          ? alpha(theme.palette.primary.main, 0.45)
                          : 'transparent'
                      }`,
                      bgcolor: isSelected
                        ? alpha(theme.palette.primary.main, 0.09)
                        : 'transparent',
                    }}
                  >
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        mb: 0.4,
                      }}
                    >
                      <Stack
                        direction="row"
                        spacing={0.75}
                        sx={{ alignItems: 'center', minWidth: 0 }}
                      >
                        {cand.subscriptionName && (
                          <Box
                            sx={{
                              px: 0.7,
                              py: 0.1,
                              borderRadius: 1,
                              fontSize: 10,
                              fontWeight: 700,
                              bgcolor: alpha(badgeColor, 0.16),
                              color: badgeColor,
                              flexShrink: 0,
                            }}
                          >
                            {cand.subscriptionName}
                          </Box>
                        )}
                        <Typography
                          variant="caption"
                          sx={{
                            fontWeight: isSelected ? 700 : 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {stripSubscriptionPrefix(
                            cand.proxyName,
                            cand.subscriptionName,
                          )}
                        </Typography>
                      </Stack>

                      <Stack
                        direction="row"
                        spacing={0.5}
                        sx={{ alignItems: 'center', flexShrink: 0 }}
                      >
                        <Typography
                          variant="caption"
                          sx={{
                            fontWeight: 700,
                            color: barColor,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {cand.delayMs}ms
                        </Typography>
                        <Tooltip
                          title={
                            isPinned ? '取消固定并恢复自动' : '固定使用此节点'
                          }
                        >
                          <IconButton
                            size="small"
                            sx={{ p: 0.35 }}
                            color={isPinned ? 'warning' : 'default'}
                            onClick={() => {
                              void onPinProxy(
                                site.id,
                                isPinned ? null : cand.proxyName,
                              )
                            }}
                          >
                            {isPinned ? (
                              <PushPinRounded sx={{ fontSize: 15 }} />
                            ) : (
                              <PushPinOutlined sx={{ fontSize: 15 }} />
                            )}
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </Stack>
                    <Box
                      sx={{
                        height: 4,
                        borderRadius: 2,
                        bgcolor: alpha(barColor, 0.16),
                        overflow: 'hidden',
                      }}
                    >
                      <Box
                        sx={{
                          width: `${pct}%`,
                          height: '100%',
                          borderRadius: 2,
                          bgcolor: barColor,
                        }}
                      />
                    </Box>
                  </Box>
                )
              })}
            </Stack>
          )}
        </Box>
      </Collapse>
    </Box>
  )
}
