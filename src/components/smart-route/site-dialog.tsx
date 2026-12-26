import { AddRounded, LanguageRounded } from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import { nanoid } from 'nanoid'
import { useState } from 'react'

import type { SmartSiteRule } from '@/services/smart-route'

import { SITE_PRESETS, extractDomainFromUrl, type SitePreset } from './presets'

interface SiteDialogProps {
  open: boolean
  initialSite: SmartSiteRule | null
  saving: boolean
  onClose: () => void
  onSave: (site: SmartSiteRule) => Promise<void>
}

export const SiteDialog = ({
  open,
  initialSite,
  saving,
  onClose,
  onSave,
}: SiteDialogProps) => {
  const theme = useTheme()
  const [name, setName] = useState(initialSite?.name ?? '')
  const [testUrl, setTestUrl] = useState(initialSite?.testUrl ?? '')
  const [domains, setDomains] = useState<string[]>(initialSite?.domains ?? [])
  const [domainInput, setDomainInput] = useState('')
  const [intervalOverride, setIntervalOverride] = useState(
    initialSite?.intervalSecsOverride
      ? String(initialSite.intervalSecsOverride)
      : '',
  )
  const [error, setError] = useState<string | null>(null)

  const handleApplyPreset = (preset: SitePreset) => {
    setName(preset.name)
    setTestUrl(preset.testUrl)
    setDomains(preset.domains)
    setError(null)
  }

  const handleUrlBlur = () => {
    const extracted = extractDomainFromUrl(testUrl)
    if (extracted) {
      if (domains.length === 0) {
        setDomains([extracted])
      }
      if (!name.trim()) {
        setName(extracted)
      }
    }
  }

  const handleAddDomain = () => {
    const cleaned = extractDomainFromUrl(domainInput)
    if (!cleaned) return
    if (!domains.includes(cleaned)) {
      setDomains((prev) => [...prev, cleaned])
    }
    setDomainInput('')
  }

  const handleRemoveDomain = (target: string) => {
    setDomains((prev) => prev.filter((d) => d !== target))
  }

  const handleConfirm = async () => {
    const trimmedUrl = testUrl.trim()
    if (!trimmedUrl) {
      setError('请输入目标检测网址，例如 https://chatgpt.com')
      return
    }
    const normalizedUrl = /^https?:\/\//i.test(trimmedUrl)
      ? trimmedUrl
      : `https://${trimmedUrl}`
    const fallbackDomain = extractDomainFromUrl(normalizedUrl)
    const finalDomains =
      domains.length > 0 ? domains : fallbackDomain ? [fallbackDomain] : []

    if (finalDomains.length === 0) {
      setError('无法从网址解析域名，请检查输入格式')
      return
    }

    const parsedInterval = intervalOverride.trim()
      ? Number.parseInt(intervalOverride.trim(), 10)
      : null
    if (
      parsedInterval !== null &&
      (Number.isNaN(parsedInterval) || parsedInterval < 15)
    ) {
      setError('自定义检测间隔不能小于 15 秒')
      return
    }

    setError(null)
    try {
      await onSave({
        id: initialSite?.id ?? nanoid(8),
        name: name.trim() || finalDomains[0],
        testUrl: normalizedUrl,
        domains: finalDomains,
        enabled: initialSite?.enabled ?? true,
        autoSwitch: initialSite?.autoSwitch ?? true,
        pinnedProxy: initialSite?.pinnedProxy ?? undefined,
        intervalSecsOverride: parsedInterval ?? undefined,
      })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <LanguageRounded color="primary" />
          <Typography variant="h6" sx={{ fontWeight: 700 }}>
            {initialSite ? '编辑智能选优网址' : '添加自定义网址'}
          </Typography>
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        {!initialSite && (
          <Box sx={{ mb: 2.25 }}>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mb: 1, fontWeight: 600 }}
            >
              常用网站快速模板（自动填充关联域名）：
            </Typography>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
              {SITE_PRESETS.map((preset) => (
                <Chip
                  key={preset.id}
                  size="small"
                  label={preset.name}
                  clickable
                  onClick={() => handleApplyPreset(preset)}
                  sx={{
                    fontWeight: 600,
                    border: `1px solid ${alpha(preset.accent, 0.35)}`,
                    bgcolor: alpha(preset.accent, 0.1),
                    color:
                      theme.palette.mode === 'dark'
                        ? theme.palette.text.primary
                        : preset.accent,
                  }}
                />
              ))}
            </Stack>
          </Box>
        )}

        <Stack spacing={2}>
          <TextField
            label="显示名称"
            placeholder="例如：ChatGPT / GitHub / 公司内网"
            value={name}
            onChange={(e) => setName(e.target.value)}
            fullWidth
            size="small"
          />

          <TextField
            label="检测目标网址 (Test URL)"
            placeholder="https://chatgpt.com"
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            onBlur={handleUrlBlur}
            fullWidth
            size="small"
            helperText="后台将定期用每个代理节点访问此 URL，自动挑出针对该网址最快且可达的节点"
          />

          <Box>
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mb: 0.75, fontWeight: 600 }}
            >
              自动分流匹配域名（支持子域名，如 chatgpt.com 自动匹配
              *.chatgpt.com）
            </Typography>
            <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
              <TextField
                size="small"
                fullWidth
                placeholder="补充关联域名，例如 openai.com，按回车添加"
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddDomain()
                  }
                }}
              />
              <Button
                variant="outlined"
                startIcon={<AddRounded />}
                onClick={handleAddDomain}
                sx={{ whiteSpace: 'nowrap' }}
              >
                添加
              </Button>
            </Stack>

            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
              {domains.map((domain) => (
                <Chip
                  key={domain}
                  size="small"
                  label={domain}
                  onDelete={() => handleRemoveDomain(domain)}
                  variant="outlined"
                />
              ))}
            </Stack>
          </Box>

          <TextField
            label="独立检测间隔（秒，可选）"
            placeholder="留空则使用全局默认间隔"
            type="number"
            value={intervalOverride}
            onChange={(e) => setIntervalOverride(e.target.value)}
            size="small"
            fullWidth
            slotProps={{
              htmlInput: { min: 15 },
            }}
          />
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={onClose} disabled={saving}>
          取消
        </Button>
        <Button
          variant="contained"
          disabled={saving}
          onClick={() => {
            void handleConfirm()
          }}
        >
          {saving ? '保存中…' : '保存规则'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
