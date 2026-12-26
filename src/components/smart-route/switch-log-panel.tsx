import {
  ArrowForwardRounded,
  ExpandLessRounded,
  ExpandMoreRounded,
  HistoryRounded,
} from '@mui/icons-material'
import {
  Box,
  Chip,
  Collapse,
  IconButton,
  Stack,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import dayjs from 'dayjs'
import { useState } from 'react'

import type { SmartSwitchEvent } from '@/services/smart-route'

import { getSubscriptionColor, stripSubscriptionPrefix } from './presets'

interface SwitchLogPanelProps {
  events: SmartSwitchEvent[]
}

const REASON_LABELS: Record<
  string,
  { label: string; color: 'success' | 'info' | 'warning' | 'primary' }
> = {
  initial: { label: '初始优选', color: 'info' },
  faster: { label: '提速切换', color: 'success' },
  failover: { label: '故障转移', color: 'warning' },
  pinned: { label: '手动固定', color: 'primary' },
}

export const SwitchLogPanel = ({ events }: SwitchLogPanelProps) => {
  const theme = useTheme()
  const isDark = theme.palette.mode === 'dark'
  const [open, setOpen] = useState(true)

  return (
    <Box
      sx={{
        borderRadius: 3,
        border: `1px solid ${theme.palette.divider}`,
        bgcolor: isDark ? '#151E32' : '#FFFFFF',
        overflow: 'hidden',
      }}
    >
      <Stack
        direction="row"
        onClick={() => setOpen((prev) => !prev)}
        sx={{
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2.25,
          py: 1.5,
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <HistoryRounded color="primary" fontSize="small" />
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            自动切换记录
          </Typography>
          <Chip size="small" label={events.length} sx={{ height: 20 }} />
        </Stack>

        <IconButton size="small">
          {open ? (
            <ExpandLessRounded fontSize="small" />
          ) : (
            <ExpandMoreRounded fontSize="small" />
          )}
        </IconButton>
      </Stack>

      <Collapse in={open}>
        <Box
          sx={{
            px: 2.25,
            pb: 2,
            maxHeight: 260,
            overflowY: 'auto',
          }}
        >
          {events.length === 0 ? (
            <Typography variant="caption" color="text.secondary">
              尚无切换记录。开始定时检测后，所有自动优选与故障转移都会实时记录在这里。
            </Typography>
          ) : (
            <Stack spacing={1}>
              {events.map((ev) => {
                const meta = REASON_LABELS[ev.reason] ?? {
                  label: ev.reason,
                  color: 'info' as const,
                }
                const subColor = ev.toSubscription
                  ? getSubscriptionColor(ev.toSubscription)
                  : theme.palette.primary.main

                return (
                  <Stack
                    key={`${ev.timestamp}-${ev.siteId}-${ev.toProxy}-${ev.reason}`}
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1}
                    sx={{
                      alignItems: { xs: 'flex-start', sm: 'center' },
                      p: 1,
                      borderRadius: 1.75,
                      bgcolor: isDark
                        ? alpha('#0B1120', 0.55)
                        : alpha('#F8FAFC', 0.9),
                    }}
                  >
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        fontFamily: 'monospace',
                        flexShrink: 0,
                        minWidth: 68,
                      }}
                    >
                      {dayjs.unix(ev.timestamp).format('HH:mm:ss')}
                    </Typography>

                    <Chip
                      size="small"
                      label={meta.label}
                      color={meta.color}
                      variant="outlined"
                      sx={{ height: 20, fontSize: 11, fontWeight: 600 }}
                    />

                    <Typography
                      variant="caption"
                      sx={{ fontWeight: 700, minWidth: 72 }}
                    >
                      {ev.siteName}
                    </Typography>

                    <Stack
                      direction="row"
                      spacing={0.75}
                      sx={{
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      {ev.fromProxy && (
                        <>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{
                              textDecoration: 'line-through',
                              maxWidth: 180,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {stripSubscriptionPrefix(ev.fromProxy)}
                            {ev.fromDelayMs ? ` (${ev.fromDelayMs}ms)` : ''}
                          </Typography>
                          <ArrowForwardRounded
                            sx={{ fontSize: 14, color: 'text.disabled' }}
                          />
                        </>
                      )}

                      {ev.toSubscription && (
                        <Box
                          sx={{
                            px: 0.65,
                            py: 0.1,
                            borderRadius: 0.75,
                            fontSize: 10,
                            fontWeight: 700,
                            bgcolor: alpha(subColor, 0.16),
                            color: subColor,
                          }}
                        >
                          {ev.toSubscription}
                        </Box>
                      )}

                      <Typography variant="caption" sx={{ fontWeight: 700 }}>
                        {stripSubscriptionPrefix(ev.toProxy, ev.toSubscription)}
                      </Typography>

                      {ev.toDelayMs > 0 && (
                        <Typography
                          variant="caption"
                          sx={{
                            fontWeight: 700,
                            color: 'success.main',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {ev.toDelayMs}ms
                        </Typography>
                      )}
                    </Stack>
                  </Stack>
                )
              })}
            </Stack>
          )}
        </Box>
      </Collapse>
    </Box>
  )
}
