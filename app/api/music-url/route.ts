/**
 * 音乐播放 URL 获取 API
 * POST /api/music-url
 * Body: { uid: string, quality?: QualityType }，兼容旧 musicInfo 请求
 *
 * 需登录（requireUser），未登录返回 401。
 */

import { NextRequest } from 'next/server'
import { createSuccessResponse, createErrorResponse, ErrorCodes } from '@/lib/api-response'
import { getStorageSongmidForMusicInfo, resolveMusicInfoById } from '@/lib/db'
import { getSystemSetting } from '@/lib/services/system-settings'
import { logger } from '@/lib/logger'
import { musicSourceManager } from '@/lib/music-source-manager'
import { shouldProbeDirectPlayback } from '@/lib/services/site-settings'
import { verifyMusicAudio } from '@/lib/server/audio-probe'
import { playbackQualities, PLAYBACK_BUDGET_MS } from '@/lib/server/playback-selection'
import { parseIntervalToSeconds } from '@/lib/types/player'
import { VALID_QUALITIES, isQuality } from '@/lib/quality-options'
import { requireUser, AuthError } from '@/lib/services/user-context'
import type { MusicInfo } from '@/lib/types/music'


export async function POST(request: NextRequest) {
  const response = await resolveUrl(request)
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}

async function resolveUrl(request: NextRequest) {
  try {
    await requireUser(request) // 未登录 → AuthError → 401

    const body = await request.json().catch(() => null)
    const quality = body?.quality ?? '320k'
    const legacy: MusicInfo | undefined = body?.musicInfo
    const uid = typeof body?.uid === 'string' ? body.uid :
      legacy?.source && legacy.songmid ? `${legacy.source}-${getStorageSongmidForMusicInfo(legacy)}` : ''
    if (!uid || uid.length > 256) {
      return createErrorResponse(ErrorCodes.INVALID_PARAMS, '缺少有效的歌曲 UID', 400)
    }

    if (!isQuality(quality)) {
      return createErrorResponse(
        ErrorCodes.QUALITY_NOT_SUPPORTED,
        `不支持的音质: ${quality}，支持: ${VALID_QUALITIES.join(', ')}`,
        400
      )
    }

    const stored = await resolveMusicInfoById(uid)
    if (!stored && !legacy) return createErrorResponse('NOT_FOUND', '找不到歌曲信息', 404)
    const surround = body?.surround === true
    const proxy = () => createSuccessResponse({
      mode: 'proxy', url: '/api/audio?' + new URLSearchParams({ uid, quality, v: '2', ...(surround ? { surround: '1' } : {}) }), quality,
    })
    if (await getSystemSetting('music.directPlayback') !== true) return proxy()
    const musicInfo = stored ?? legacy
    if (!musicInfo?.source || !musicInfo.songmid || !musicInfo.name || !musicInfo.singer) {
      return createErrorResponse(ErrorCodes.INVALID_PARAMS, '歌曲信息不完整', 400)
    }
    logger.info(
      `获取播放 URL: ${musicInfo.name} - ${musicInfo.singer} (${quality})`
    )

    const probe = await shouldProbeDirectPlayback()
    const candidates = playbackQualities(quality, surround)
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(PLAYBACK_BUDGET_MS)])
    // 在候选选择阶段探测，失败交由管理器继续同档换源，再降级。
    const resolved = await musicSourceManager.resolveMusicUrl(musicInfo, candidates, async candidate => {
      const parsed = new URL(candidate.url)
      if (!/^https?:\/\//i.test(candidate.url) || parsed.username || parsed.password) {
        throw new Error('无效的直连地址')
      }
      if (probe) await verifyMusicAudio(candidate.url, candidate.quality, signal, parseIntervalToSeconds(musicInfo.interval))
    }, signal)
    return createSuccessResponse({ mode: 'direct', url: resolved.url, quality: resolved.quality })
  } catch (error) {
    if (error instanceof AuthError) {
      return createErrorResponse('UNAUTHORIZED', error.message, 401)
    }
    logger.error('获取播放 URL 失败', { type: error instanceof Error ? error.name : 'unknown' })
    return createErrorResponse(ErrorCodes.URL_FETCH_FAILED, '无法获取播放地址', 502)
  }
}
