import {
  AddRounded,
  CheckCircleOutlineRounded,
  CloudDownloadRounded,
  DeleteOutlineRounded,
  ErrorOutlineRounded,
  PlaylistAddRounded,
  RefreshRounded,
} from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { nanoid } from 'nanoid'
import { useState } from 'react'

import type {
  SmartSubscription,
  SmartSubscriptionStatus,
} from '@/services/smart-route'

import { getSubscriptionColor } from './presets'

interface SubscriptionDialogProps {
  open: boolean
  subscriptions: SmartSubscription[]
  statuses: SmartSubscriptionStatus[]
  saving: boolean
  onClose: () => void
  onSave: (subscriptions: SmartSubscription[]) => Promise<void>
  onRefreshOne: (subscriptionId: string) => Promise<void>
}

export const SubscriptionDialog = ({
  open,
  subscriptions,
  statuses,
  saving,
  onClose,
  onSave,
  onRefreshOne,
}: SubscriptionDialogProps) => {
  const theme = useTheme()
  const [draft, setDraft] = useState<SmartSubscription[]>(subscriptions)
  const [tab, setTab] = useState<'single' | 'batch'>('single')
  const [singleName, setSingleName] = useState('')
  const [singleUrl, setSingleUrl] = useState('')
  const [batchText, setBatchText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)

  const statusMap = new Map(statuses.map((s) => [s.id, s]))

  const handleAddSingle = () => {
    const trimmedUrl = singleUrl.trim()
    if (!/^https?:\/\/\S+/i.test(trimmedUrl)) {
      setError('请输入有效的 http:// 或 https:// 订阅链接')
      return
    }
    const name = singleName.trim() || `订阅 ${draft.length + 1}`
    setDraft((prev) => [
      ...prev,
      {
        id: nanoid(8),
        name,
        url: trimmedUrl,
        enabled: true,
        updateIntervalSecs: 3600,
      },
    ])
    setSingleName('')
    setSingleUrl('')
    setError(null)
  }

  const handleAddBatch = () => {
    const lines = batchText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    if (lines.length === 0) {
      setError('请粘贴至少一条订阅链接')
      return
    }

    const added: SmartSubscription[] = []
    let invalidCount = 0

    lines.forEach((line, idx) => {
      let name = ''
      let url = line
      if (line.includes('|')) {
        const [left, ...rest] = line.split('|')
        name = left.trim()
        url = rest.join('|').trim()
      }
      if (!/^https?:\/\/\S+/i.test(url)) {
        invalidCount += 1
        return
      }
      added.push({
        id: nanoid(8),
        name: name || `订阅 ${draft.length + added.length + 1}`,
        url,
        enabled: true,
        updateIntervalSecs: 3600 + (idx % 3) * 60,
      })
    })

    if (added.length === 0) {
      setError('未识别到有效的 http(s):// 订阅链接')
      return
    }

    setDraft((prev) => [...prev, ...added])
    setBatchText('')
    setError(
      invalidCount > 0
        ? `已导入 ${added.length} 条，忽略 ${invalidCount} 条无效行`
        : null,
    )
  }

  const handleToggle = (id: string) => {
    setDraft((prev) =>
      prev.map((sub) =>
        sub.id === id ? { ...sub, enabled: !sub.enabled } : sub,
      ),
    )
  }

  const handleRename = (id: string, name: string) => {
    setDraft((prev) =>
      prev.map((sub) => (sub.id === id ? { ...sub, name } : sub)),
    )
  }

  const handleDelete = (id: string) => {
    setDraft((prev) => prev.filter((sub) => sub.id !== id))
  }

  const handleRefresh = async (id: string) => {
    setRefreshingId(id)
    try {
      await onRefreshOne(id)
    } finally {
      setRefreshingId(null)
    }
  }

  const handleConfirmSave = async () => {
    setError(null)
    try {
      await onSave(draft)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ pb: 1 }}>
        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
          <CloudDownloadRounded color="primary" />
          <Box>
            <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
              多 VPN 订阅源管理
            </Typography>
            <Typography variant="caption" color="text.secondary">
              同时聚合多个机场/VPN
              订阅，所有启用的订阅节点将共同参与各网址的自动优选
            </Typography>
          </Box>
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        {error && (
          <Alert
            severity="warning"
            sx={{ mb: 2 }}
            onClose={() => setError(null)}
          >
            {error}
          </Alert>
        )}

        <Box
          sx={{
            p: 2,
            mb: 2.5,
            borderRadius: 2.5,
            border: `1px solid ${alpha(theme.palette.primary.main, 0.2)}`,
            bgcolor: alpha(theme.palette.primary.main, 0.04),
          }}
        >
          <Tabs
            value={tab}
            onChange={(_, val: 'single' | 'batch') => setTab(val)}
            sx={{ minHeight: 34, mb: 1.5 }}
          >
            <Tab
              value="single"
              label="单个添加"
              icon={<AddRounded fontSize="small" />}
              iconPosition="start"
              sx={{ minHeight: 34, py: 0.5 }}
            />
            <Tab
              value="batch"
              label="批量粘贴多个订阅"
              icon={<PlaylistAddRounded fontSize="small" />}
              iconPosition="start"
              sx={{ minHeight: 34, py: 0.5 }}
            />
          </Tabs>

          {tab === 'single' ? (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
              <TextField
                size="small"
                label="订阅名称"
                placeholder="例如：机场 A"
                value={singleName}
                onChange={(e) => setSingleName(e.target.value)}
                sx={{ width: { xs: '100%', sm: 170 } }}
              />
              <TextField
                size="small"
                fullWidth
                label="订阅链接 (Clash / Mihomo / 通用订阅)"
                placeholder="https://example.com/api/v1/client/subscribe?token=..."
                value={singleUrl}
                onChange={(e) => setSingleUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddSingle()
                }}
              />
              <Button
                variant="contained"
                onClick={handleAddSingle}
                sx={{ whiteSpace: 'nowrap', px: 2.5 }}
              >
                添加
              </Button>
            </Stack>
          ) : (
            <Stack spacing={1.25}>
              <TextField
                multiline
                minRows={3}
                maxRows={6}
                fullWidth
                size="small"
                placeholder={
                  '每行一条订阅链接，支持「名称 | 链接」或直接粘贴链接：\n主力机场 | https://sub1.example.com/link\n备用机场 | https://sub2.example.com/link'
                }
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
              />
              <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="contained" onClick={handleAddBatch}>
                  批量加入列表
                </Button>
              </Box>
            </Stack>
          )}
        </Box>

        <Stack
          direction="row"
          sx={{
            alignItems: 'center',
            justifyContent: 'space-between',
            mb: 1.25,
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            已配置的订阅源（{draft.filter((s) => s.enabled).length} /{' '}
            {draft.length} 已启用）
          </Typography>
        </Stack>

        {draft.length === 0 ? (
          <Box
            sx={{
              py: 4,
              textAlign: 'center',
              borderRadius: 2,
              border: `1px dashed ${theme.palette.divider}`,
              color: 'text.secondary',
            }}
          >
            <Typography variant="body2">
              暂无订阅源，请在上方添加一个或多个 VPN 订阅链接
            </Typography>
          </Box>
        ) : (
          <Stack spacing={1.25}>
            {draft.map((sub) => {
              const st = statusMap.get(sub.id)
              const accent = getSubscriptionColor(sub.name)
              const isSaved = subscriptions.some((orig) => orig.id === sub.id)
              return (
                <Box
                  key={sub.id}
                  sx={{
                    p: 1.5,
                    borderRadius: 2,
                    border: `1px solid ${alpha(accent, sub.enabled ? 0.28 : 0.12)}`,
                    bgcolor:
                      theme.palette.mode === 'dark'
                        ? alpha('#1E293B', sub.enabled ? 0.7 : 0.35)
                        : alpha('#FFFFFF', sub.enabled ? 0.95 : 0.6),
                    opacity: sub.enabled ? 1 : 0.65,
                  }}
                >
                  <Stack
                    direction="row"
                    spacing={1.25}
                    sx={{ alignItems: 'center', mb: 0.75 }}
                  >
                    <Box
                      sx={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        bgcolor: accent,
                        flexShrink: 0,
                      }}
                    />
                    <TextField
                      size="small"
                      variant="standard"
                      value={sub.name}
                      onChange={(e) => handleRename(sub.id, e.target.value)}
                      sx={{ minWidth: 130, maxWidth: 200 }}
                      slotProps={{
                        input: {
                          style: { fontWeight: 700, fontSize: 14 },
                        },
                      }}
                    />

                    {st && (
                      <Chip
                        size="small"
                        icon={
                          st.status === 'error' ? (
                            <ErrorOutlineRounded fontSize="small" />
                          ) : (
                            <CheckCircleOutlineRounded fontSize="small" />
                          )
                        }
                        label={
                          st.status === 'error'
                            ? '更新失败'
                            : `${st.nodeCount} 节点`
                        }
                        color={
                          st.status === 'error'
                            ? 'error'
                            : st.nodeCount > 0
                              ? 'success'
                              : 'default'
                        }
                        variant="outlined"
                        sx={{ height: 24 }}
                      />
                    )}

                    <Box sx={{ flex: 1 }} />

                    {isSaved && sub.enabled && (
                      <Tooltip title="立即拉取更新该订阅">
                        <IconButton
                          size="small"
                          disabled={refreshingId === sub.id}
                          onClick={() => {
                            void handleRefresh(sub.id)
                          }}
                        >
                          <RefreshRounded fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}

                    <Switch
                      size="small"
                      checked={sub.enabled}
                      onChange={() => handleToggle(sub.id)}
                    />

                    <Tooltip title="删除订阅">
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => handleDelete(sub.id)}
                      >
                        <DeleteOutlineRounded fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Stack>

                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{
                      display: 'block',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      pl: 2.5,
                      fontFamily: 'monospace',
                    }}
                  >
                    {sub.url}
                  </Typography>
                  {st?.lastError && (
                    <Typography
                      variant="caption"
                      color="error.main"
                      sx={{ display: 'block', pl: 2.5, mt: 0.5 }}
                    >
                      {st.lastError}
                    </Typography>
                  )}
                </Box>
              )
            })}
          </Stack>
        )}
      </DialogContent>

      <Divider />
      <DialogActions sx={{ px: 3, py: 1.75 }}>
        <Button onClick={onClose} disabled={saving}>
          取消
        </Button>
        <Button
          variant="contained"
          disabled={saving}
          onClick={() => {
            void handleConfirmSave()
          }}
        >
          {saving ? '正在应用到内核…' : '保存并重载内核'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
