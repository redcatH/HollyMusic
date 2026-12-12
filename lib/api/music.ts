import type { ListenerApi } from '@/lib/contracts/listener'
/**
 * 播放 URL 与媒体资源 API
 */

import { apiGet, apiPost } from './client'
import type { MusicInfo, QualityType, TrackData, TrackQualities } from '@/lib/contracts'

type PlaybackRequest = ListenerApi['POST /api/music-url']

export function resolvePlayback(body: PlaybackRequest['body'], signal: AbortSignal) {
  return apiPost<PlaybackRequest['data']>('music-url', body, signal)
}

export function getMusicUrl(
  musicInfo: MusicInfo,
  quality: QualityType = '320k'
): Promise<{ url: string; quality?: QualityType }> {
  return apiPost<{ url: string; quality?: QualityType }>('music-url', { musicInfo, quality })
}

/**
 * 构建音频缓存 serve URL。
 * 走 /api/audio，由服务端磁盘缓存 + Range 支持，
 * 浏览器原生 GET + Range，seek/暂停/恢复全程服务端处理。
 */
export function buildAudioUrl(uid: string, quality: QualityType = '320k', options?: { exact?: boolean; surround?: boolean }): string {
  // 切换 HTTP 缓存键，避开旧版本仍在 max-age 内的试听响应（含无 SW 的浏览器）。
  return `/api/audio?uid=${encodeURIComponent(uid)}&quality=${encodeURIComponent(quality)}&v=2${options?.exact ? '&exact=1' : ''}${options?.surround ? '&surround=1' : ''}`
}

/**
 * 构建封面 URL。
 * cacheKey 通常传当前 musicInfo.img：当音源修正专辑图时，浏览器不会继续使用同 UID 的旧封面缓存。
 */
export function buildCoverUrl(uid: string, cacheKey?: string | null): string {
  const version = cacheKey || '2'
  return `/api/cover/${encodeURIComponent(uid)}?v=${encodeURIComponent(version)}`
}

/** 通过 uid 反查曲目元数据（分享链接 ?uid= 自动播放用） */
export function getTrackByUid(uid: string): Promise<TrackData> {
  return apiGet('track', { uid })
}

export function getTrackQualities(uids: string[]): Promise<TrackQualities> {
  return apiPost('track', { uids }, AbortSignal.timeout(8000))
}
