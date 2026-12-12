/** 浏览器与服务端共享的公开站点设置；不包含部署或账号信息。 */
export interface SiteSettings {
  name: string
  description: string
  directPlayback?: boolean
}

export const DEFAULT_SITE_SETTINGS: Readonly<SiteSettings> = Object.freeze({
  name: 'Holly Music',
  description: '把时间交给音乐',
})
export const SITE_NAME_MAX_LENGTH = 100
export const SITE_DESCRIPTION_MAX_LENGTH = 200
export const PROJECT_URL = 'https://github.com/redcatH/HollyMusic'

export class SiteSettingsError extends Error {}

function validateText(value: unknown, label: string, maxLength: number, required: boolean): string {
  if (typeof value !== 'string') throw new SiteSettingsError(`${label}必须是文本`)
  const text = value.trim()
  if (required && !text) throw new SiteSettingsError(`请填写${label}`)
  if (text.length > maxLength) throw new SiteSettingsError(`${label}不能超过 ${maxLength} 个字符`)
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(text)) throw new SiteSettingsError(`${label}不能包含控制字符或换行`)
  return text
}

/** 返回新的白名单对象，避免把 API 或本地缓存中的其他字段带入展示层。 */
export function parseSiteSettings(value: unknown): SiteSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SiteSettingsError('站点设置格式无效')
  const record = value as Record<string, unknown>
  return {
    ...(record.directPlayback === true ? { directPlayback: true } : {}),
    name: validateText(record.name, '站点名称', SITE_NAME_MAX_LENGTH, true),
    description: validateText(record.description, '站点简介', SITE_DESCRIPTION_MAX_LENGTH, false),
  }
}

export interface AdminSiteSettings extends SiteSettings {
  directPlaybackProbe?: boolean
}

export const DEFAULT_PLAYBACK_SETTINGS = { directPlayback: false, directPlaybackProbe: true } as const

/** 旧客户端缺少该字段时保留数据库值，避免编辑名称意外改变播放策略。 */
export function parseAdminSiteSettings(value: unknown): AdminSiteSettings {
  const settings: AdminSiteSettings = parseSiteSettings(value)
  for (const key of ['directPlayback', 'directPlaybackProbe'] as const) {
    const option = (value as Record<string, unknown>)[key]
    if (option === undefined) continue
    if (typeof option !== 'boolean') throw new SiteSettingsError('直连设置必须是布尔值')
    settings[key] = option
  }
  return settings
}
