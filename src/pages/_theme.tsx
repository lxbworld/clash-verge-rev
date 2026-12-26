import getSystem from '@/utils/get-system'
const OS = getSystem()

export const defaultTheme = {
  primary_color: '#4F46E5',
  secondary_color: '#0EA5E9',
  primary_text: '#0F172A',
  secondary_text: '#475569',
  info_color: '#0284C7',
  error_color: '#E11D48',
  warning_color: '#D97706',
  success_color: '#059669',
  background_color: '#F4F6FB',
  font_family: `-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", Roboto, "Helvetica Neue", Arial, sans-serif, "Apple Color Emoji"${
    OS === 'windows' ? ', twemoji mozilla' : ''
  }`,
}

export const defaultDarkTheme = {
  ...defaultTheme,
  primary_color: '#6366F1',
  secondary_color: '#22D3EE',
  primary_text: '#F8FAFC',
  background_color: '#0F172A',
  secondary_text: '#94A3B8',
  info_color: '#38BDF8',
  error_color: '#FB7185',
  warning_color: '#FBBF24',
  success_color: '#34D399',
}
