import { randomUUID } from 'node:crypto'
import { audioServe, type AudioUpstream } from '@/lib/audio-serve'
import { urlCache } from '@/lib/cache-manager'
import { logger } from '@/lib/logger'
import { musicSourceManager } from '@/lib/music-source-manager'
import { PLAYBACK_ATTEMPTS_HEADER, PLAYBACK_CANDIDATES_FAILED, PLAYBACK_ERROR_HEADER, PLAYBACK_QUALITY_HEADER, PLAYBACK_REQUEST_ID_HEADER } from '@/lib/playback-protocol'
import { PLAYBACK_BUDGET_MS, playbackQualities } from './playback-selection'
import { isQuality } from '@/lib/quality-options'
import { getMusicAudioCacheKeyPrefix, getMusicAudioTrackKey } from '@/lib/server/music-audio-cache-key'
import { describePlaybackError, PlaybackError } from '@/lib/server/playback-diagnostics'
import { cacheNativeLyricForMusic } from '@/lib/services/lyrics'
import type { MusicInfo, QualityType } from '@/lib/types/music'
import { parseIntervalToSeconds } from '@/lib/types/player'
import { observeListener } from './listener-metrics'
import { verifyMusicAudio } from './audio-probe'

export { verifyMusicAudio } from './audio-probe'

const FALLBACK_TTL_MS = 2 * 60_000

interface MusicAudioRequest {
  musicInfo: MusicInfo
  quality: QualityType
  surround?: boolean
  exact?: boolean
  rangeHeader: string | null
  isHead: boolean
  requestId?: string
}

export async function serveMusicAudio(request: MusicAudioRequest): Promise<Response> {
  return observeListener('stream', request.musicInfo.source, () => serveCandidates(request))
}

async function serveCandidates(request: MusicAudioRequest): Promise<Response> {
  const { musicInfo, quality, surround, exact, rangeHeader, isHead } = request
  const requestId = request.requestId ?? randomUUID()
  const candidates = playbackQualities(quality, surround, exact)
  const trackKey = getMusicAudioTrackKey(musicInfo)
  const cacheKeyPrefix = getMusicAudioCacheKeyPrefix(trackKey)
  const fallbackKey = `audio-selection:${trackKey}:${quality}:${Boolean(surround)}`
  const pinned = !exact && (rangeHeader || isHead) ? urlCache.get(fallbackKey) : null
  const selected = isQuality(pinned) && candidates.includes(pinned) ? [pinned] : candidates
  const signal = AbortSignal.timeout(PLAYBACK_BUDGET_MS)
  const intervalSec = parseIntervalToSeconds(musicInfo.interval)
  const context = { requestId, track: trackKey, requestedQuality: quality, surround: Boolean(surround), exact: Boolean(exact),
    method: isHead ? 'HEAD' : 'GET', range: Boolean(rangeHeader) }
  const attempts: Array<{ quality: QualityType; status: number; code: string }> = []

  await audioServe.ensureInitialized()
  for (const candidate of selected) {
    if (signal.aborted) break
    const upstreamUrlResolver = async (): Promise<AudioUpstream> => {
      let media: Omit<AudioUpstream, 'url'> | undefined
      const resolved = await musicSourceManager.resolveMusicUrl(musicInfo, [candidate], async ({ url }) => {
        media = await verifyMusicAudio(url, candidate, signal, intervalSec)
      }, signal, ...(request.requestId ? [requestId] as const : []))
      if (!media) throw new Error('音频规格未确认')
      return { url: resolved.url, ...media }
    }
    const response = await audioServe.serve({
      cacheKey: `${cacheKeyPrefix}${candidate}`,
      upstreamUrlResolver,
      rangeHeader,
      isHead,
      intervalSec,
      onCached: () => cacheNativeLyricForMusic(musicInfo),
    }).catch((error: unknown) => {
      const code = error instanceof PlaybackError ? error.code : 'AUDIO_STREAM_FAILED'
      logger.warn('[playback] 音频流异常', { ...context, quality: candidate, code, ...describePlaybackError(error) })
      return new Response(null, { status: 502, headers: { [PLAYBACK_ERROR_HEADER]: code } })
    })
    response.headers.set(PLAYBACK_REQUEST_ID_HEADER, requestId)
    if (response.ok) {
      if (!exact) urlCache.set(fallbackKey, candidate, FALLBACK_TTL_MS)
      response.headers.set(PLAYBACK_QUALITY_HEADER, candidate)
      // 偏好地址可在上游恢复后命中另一份文件，实际版本地址才能复用 HTTP 缓存。
      if (!exact) response.headers.set('Cache-Control', 'no-store')
      return response
    }
    const code = response.headers.get(PLAYBACK_ERROR_HEADER) ?? 'AUDIO_STREAM_HTTP'
    attempts.push({ quality: candidate, status: response.status, code })
    if (response.status !== 502 && response.status !== 403 && response.status !== 404) {
      logger.warn('[playback] 音频请求失败', { ...context, attempts })
      response.headers.set(PLAYBACK_ERROR_HEADER, code)
      return response
    }
    void response.body?.cancel().catch(() => {})
  }
  const status = attempts.at(-1)?.status ?? 502
  logger.warn('[playback] 音质候选均不可用', { ...context, attempts, timedOut: signal.aborted })
  const headers = {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    [PLAYBACK_REQUEST_ID_HEADER]: requestId,
    [PLAYBACK_ERROR_HEADER]: PLAYBACK_CANDIDATES_FAILED,
    [PLAYBACK_ATTEMPTS_HEADER]: JSON.stringify(attempts),
  }
  const error = { code: PLAYBACK_CANDIDATES_FAILED, message: '所选音质暂不可用', requestId, attempts }
  return new Response(isHead ? null : JSON.stringify({ success: false, error }), { status, headers })
}
