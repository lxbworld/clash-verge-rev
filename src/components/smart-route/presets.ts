export interface SitePreset {
  id: string
  name: string
  testUrl: string
  domains: string[]
  accent: string
}

export const SITE_PRESETS: SitePreset[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    testUrl: 'https://chatgpt.com',
    domains: [
      'chatgpt.com',
      'openai.com',
      'oaistatic.com',
      'oaiusercontent.com',
    ],
    accent: '#10A37F',
  },
  {
    id: 'claude',
    name: 'Claude',
    testUrl: 'https://claude.ai',
    domains: ['claude.ai', 'anthropic.com'],
    accent: '#D97757',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    testUrl: 'https://gemini.google.com',
    domains: ['gemini.google.com', 'generativelanguage.googleapis.com'],
    accent: '#4285F4',
  },
  {
    id: 'github',
    name: 'GitHub',
    testUrl: 'https://github.com',
    domains: ['github.com', 'githubusercontent.com', 'githubassets.com'],
    accent: '#6366F1',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    testUrl: 'https://www.youtube.com/generate_204',
    domains: ['youtube.com', 'googlevideo.com', 'ytimg.com'],
    accent: '#EF4444',
  },
  {
    id: 'google',
    name: 'Google',
    testUrl: 'https://www.google.com/generate_204',
    domains: ['google.com', 'googleapis.com', 'gstatic.com'],
    accent: '#2563EB',
  },
  {
    id: 'x',
    name: 'X (Twitter)',
    testUrl: 'https://x.com',
    domains: ['x.com', 'twitter.com', 'twimg.com'],
    accent: '#0EA5E9',
  },
  {
    id: 'netflix',
    name: 'Netflix',
    testUrl: 'https://www.netflix.com',
    domains: ['netflix.com', 'nflxvideo.net'],
    accent: '#DC2626',
  },
]

const SUB_COLORS = [
  '#6366F1',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#EC4899',
  '#8B5CF6',
  '#14B8A6',
  '#F97316',
]

export const getSubscriptionColor = (name: string): string => {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  }
  return SUB_COLORS[hash % SUB_COLORS.length]
}

export const stripSubscriptionPrefix = (
  proxyName: string,
  subName?: string | null,
): string => {
  if (subName) {
    const prefix = `[${subName}] `
    if (proxyName.startsWith(prefix)) {
      return proxyName.slice(prefix.length)
    }
  }
  const match = /^\[[^\]]+\]\s+(.+)$/.exec(proxyName)
  return match ? match[1] : proxyName
}

export const extractDomainFromUrl = (raw: string): string | null => {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`
    const parsed = new URL(withScheme)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
    return host || null
  } catch {
    return null
  }
}

export const formatDelayLevel = (
  delayMs: number | null | undefined,
): 'good' | 'medium' | 'slow' | 'unknown' => {
  if (!delayMs || delayMs <= 0) return 'unknown'
  if (delayMs < 150) return 'good'
  if (delayMs < 350) return 'medium'
  return 'slow'
}
