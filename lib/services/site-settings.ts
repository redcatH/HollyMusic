import type { PrismaClient } from '@/lib/generated/prisma'
import { prisma } from '@/lib/db'
import { DEFAULT_PLAYBACK_SETTINGS, DEFAULT_SITE_SETTINGS, parseSiteSettings, parseAdminSiteSettings, type AdminSiteSettings } from '@/lib/site-settings'
import { type SettingDatabase, getSystemSetting, setSystemSetting } from './system-settings'

export async function shouldProbeDirectPlayback(db?: SettingDatabase): Promise<boolean> {
  return (await getSystemSetting('music.directPlaybackProbe', db)) ?? DEFAULT_PLAYBACK_SETTINGS.directPlaybackProbe
}

/** 同一快照读取站点设置；旧实例无需写入默认值或执行额外迁移。 */
export async function getSiteSettings(db: PrismaClient = prisma, admin = false): Promise<AdminSiteSettings> {
  return db.$transaction(async tx => {
    const name = await getSystemSetting('site.name', tx)
    const description = await getSystemSetting('site.description', tx)
    const settings = parseSiteSettings({
      name: name ?? DEFAULT_SITE_SETTINGS.name,
      description: description ?? DEFAULT_SITE_SETTINGS.description,
    })
    const directPlayback = (await getSystemSetting('music.directPlayback', tx)) === true
    if (admin) return { ...settings, directPlayback, directPlaybackProbe: await shouldProbeDirectPlayback(tx) }
    return directPlayback ? { ...settings, directPlayback } : settings
  })
}

export async function updateSiteSettings(value: unknown, db: PrismaClient = prisma): Promise<AdminSiteSettings> {
  const settings = parseAdminSiteSettings(value)
  await db.$transaction(async tx => {
    if (settings.directPlayback !== undefined) await setSystemSetting('music.directPlayback', settings.directPlayback, tx)
    if (settings.directPlaybackProbe !== undefined) await setSystemSetting('music.directPlaybackProbe', settings.directPlaybackProbe, tx)
    await setSystemSetting('site.name', settings.name, tx)
    await setSystemSetting('site.description', settings.description, tx)
  })
  return settings
}
