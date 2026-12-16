import fsp from 'fs/promises'
import path from 'path'
import { getAudioServeConfig } from '@/lib/audio-serve'
import { searchCache } from '@/lib/cache-manager'
import { prisma } from '@/lib/db'
import { logger } from '@/lib/logger'
import { musicSourceManager } from '@/lib/music-source-manager'
import { VALID_QUALITIES } from '@/lib/quality-options'
import { getLyricSidecarPath, getTranslationLyricSidecarPath, getWordLyricSidecarPath } from '@/lib/server/lyric-cache'
import { normalizeLyricResult, type LyricRequestStatus, type LyricResult } from '@/lib/server/lyric-normalize'
import { getMusicAudioCacheKeyPrefix, getMusicAudioTrackKey } from '@/lib/server/music-audio-cache-key'
import { fetchNativeLyric, parseKuwoLrcx } from '@/lib/server/music-lyric'
import { parseLrcTrack, parsePlainText } from '@/lib/utils/lrc'
import type { MusicInfo } from '@/lib/types/music'

export { parseLrcTrack as parseLrc, type ParsedLyric, type ParsedLyricLine } from '@/lib/utils/lrc'

type SidecarPaths = NonNullable<ReturnType<typeof resolveSidecarPaths>>
type CachedLyric = { result: LyricResult; paths?: SidecarPaths }

type DiskLookup = { cached?: CachedLyric; target?: SidecarPaths }

interface UpgradeTask {
  readonly promise: Promise<void>
  readonly snapshot: Readonly<LyricResult>
}

const foreground = new Map<string, Promise<CachedLyric | null>>()
const titleSearches = new Map<string, Promise<LyricResult | null>>()
const invalidatedReads = new Set<string>()
const upgrades = new Map<string, UpgradeTask>()
const writes = new Map<string, Promise<void>>()
const TITLE_SEARCH_TTL_MS = 5 * 60_000
const FAILURE_RETRY_MS = 5 * 60_000
const PLAIN_RETRY_MS = 24 * 60 * 60_000
const MEMORY_LYRIC_TTL_MS = 2 * PLAIN_RETRY_MS
const LEGACY_AUDIO_QUALITIES = ['128k', '320k', 'flac', 'flac24bit'] as const

function getAudioCacheRecords(prefix: string, qualities: readonly string[] = VALID_QUALITIES): Promise<Array<{ filePath: string }>> {
  return prisma.audioCache.findMany({
    where: { cacheKey: { in: qualities.map(quality => `${prefix}${quality}`) } },
    orderBy: { lastAccessAt: 'desc' },
    select: { filePath: true },
  })
}

function resolveSidecarPaths(
  cacheDir: string,
  relativeAudioPath: string
): { audioPath: string; lyricPath: string; translationPath: string; wordPath: string } | null {
  const audioPath = path.resolve(cacheDir, relativeAudioPath)
  const relative = path.relative(cacheDir, audioPath)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null
  return {
    audioPath,
    lyricPath: getLyricSidecarPath(audioPath),
    wordPath: getWordLyricSidecarPath(audioPath),
    translationPath: getTranslationLyricSidecarPath(audioPath),
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fsp.access(filePath)
    return true
  } catch {
    return false
  }
}

async function readCachedLyric(prefix: string, cacheDir: string, qualities?: readonly string[]): Promise<DiskLookup> {
  const records = await getAudioCacheRecords(prefix, qualities)
  const lookup: DiskLookup = {}
  for (const record of records) {
    const paths = resolveSidecarPaths(cacheDir, record.filePath)
    if (!paths) continue
    try {
      if (!(await fileExists(paths.audioPath))) continue
      lookup.target ??= paths
      const lyric = (await fsp.readFile(paths.lyricPath, 'utf-8')).trim()
      if (lyric) {
        const tlyric = await fsp.readFile(paths.translationPath, 'utf-8').catch(() => '')
        const lxlyric = (await fsp.readFile(paths.wordPath, 'utf-8').catch(() => '')).trim()
        const result = normalizeLyricResult({ lyric, tlyric, lxlyric })
        if (result?.lxlyric) return { cached: { result, paths } }
        if (result) lookup.cached ??= { result, paths }
      }
    } catch {
      // 文件不可用时继续检查其他音质。
    }
  }
  return lookup
}

async function inspectDisk(musicInfo: MusicInfo, trackKey: string): Promise<DiskLookup> {
  const config = getAudioServeConfig()
  if (!config.enabled) return {}

  try {
    const lookup = await readCachedLyric(getMusicAudioCacheKeyPrefix(trackKey), config.cacheDir)
    // 旧版酷狗使用 Audioid 写缓存键，同一 Audioid 可能对应多个版本。
    if (!lookup.cached && musicInfo.source !== 'kg') {
      const legacy = await readCachedLyric(`${trackKey}:`, config.cacheDir, LEGACY_AUDIO_QUALITIES)
      lookup.cached = legacy.cached
      lookup.target ??= legacy.target
    }
    const { cached } = lookup
    // 早期酷我缓存将译文混在原文和 LX 两份文件里。只拆分同一正文，避免二次解码字标记。
    const result = cached?.result
    if (musicInfo.source === 'kw' && cached && result?.lxlyric && !result.tlyric &&
      result.lxlyric.replace(/<\d+,\d+(?:,\d+)?>/g, '') === result.lyric) {
      const separated = parseKuwoLrcx(result.lxlyric.replace(/\[kuwo:[^\]]*\]/gi, ''))
      if (separated?.tlyric) cached.result = separated
    }
    if (cached) logger.debug('[lyrics] disk cache hit', { trackKey })
    return lookup
  } catch (err) {
    logger.debug('[lyrics] disk cache read failed', { trackKey, err })
  }
  return {}
}

/** 先写好整组临时文件，再逐个原子替换。保留备份直到最后一个文件提交成功。 */
async function replaceSidecars(paths: SidecarPaths, result: LyricResult): Promise<void> {
  const suffix = `.tmp-${process.pid}-${crypto.randomUUID()}`
  const entries = [
    { file: paths.translationPath, text: result.tlyric },
    { file: paths.wordPath, text: result.lxlyric },
    { file: paths.lyricPath, text: result.lyric },
  ].map(entry => ({ ...entry, temp: entry.file + suffix, backup: entry.file + suffix + '.bak', exists: false }))
  const committed: typeof entries = []
  const cleanup = new Set(entries.flatMap(entry => [entry.temp, entry.backup]))
  try {
    for (const entry of entries) {
      if (entry.text) await fsp.writeFile(entry.temp, entry.text, 'utf-8')
      try {
        await fsp.copyFile(entry.file, entry.backup)
        entry.exists = true
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
    for (const entry of entries) {
      if (entry.text) await fsp.rename(entry.temp, entry.file)
      else if (entry.exists) await fsp.unlink(entry.file)
      else continue
      committed.push(entry)
    }
  } catch (error) {
    for (const entry of committed.reverse()) {
      try {
        if (entry.exists) await fsp.rename(entry.backup, entry.file)
        else await fsp.unlink(entry.file)
      } catch (rollbackError) {
        cleanup.delete(entry.backup)
        logger.error('[lyrics] sidecar rollback failed', { backup: entry.backup, rollbackError })
      }
    }
    throw error
  } finally {
    await Promise.all([...cleanup].map(file => fsp.unlink(file).catch(() => {})))
  }
}

function memoryKey(trackKey: string): string {
  return `lyrics:pending:${trackKey}`
}

function retryKey(trackKey: string): string {
  return `lyrics:upgrade:${trackKey}`
}

function pendingLyric(trackKey: string): LyricResult | null {
  return searchCache.get(memoryKey(trackKey)) as LyricResult | null
}

/** 只串行化磁盘检查与提交。每次通知都排到队尾，重新确认音频和待写歌词。 */
function persistLyricForMusic(musicInfo: MusicInfo, trackKey: string, original?: CachedLyric): Promise<void> {
  const previous = writes.get(trackKey) ?? Promise.resolve()
  const task = previous.then(async () => {
    const pending = pendingLyric(trackKey)
    if (!pending) return
    const { cached, target } = await inspectDisk(musicInfo, trackKey)
    if (pendingLyric(trackKey) !== pending) return

    // 只允许升级发起时读到的那份普通歌词。其他任务已写入的版本优先。
    if (cached) {
      if (!original || cached.result.lxlyric ||
        cached.result.lyric !== original.result.lyric || cached.result.tlyric !== original.result.tlyric ||
        (original.paths && cached.paths?.audioPath !== original.paths.audioPath)) {
        searchCache.delete(memoryKey(trackKey))
        return
      }
    } else if (original?.paths) {
      // 升级期间原音频或边车已清理，不恢复已删除的版本。
      searchCache.delete(memoryKey(trackKey))
      return
    }
    const paths = cached?.paths ?? target
    if (!paths) return
    // 提交可能在一次跨文件读取中完整结束。只标记当前在途的同曲读取。
    if (foreground.has(trackKey)) invalidatedReads.add(trackKey)
    await replaceSidecars(paths, pending)
    if (pendingLyric(trackKey) === pending) searchCache.delete(memoryKey(trackKey))
  }).catch(error => {
    if (original) recordRetry(trackKey, true)
    logger.warn('[lyrics] cache save failed', { trackKey, error })
  }).finally(() => {
    if (writes.get(trackKey) === task) writes.delete(trackKey)
  })
  writes.set(trackKey, task)
  return task
}

/** 平台内部自行回退。首份有效歌词即为最终结果，所有字段来自同一来源。 */
async function fetchFromSources(musicInfo: MusicInfo, status: LyricRequestStatus): Promise<LyricResult | null> {
  try {
    const native = normalizeLyricResult(await fetchNativeLyric(musicInfo, status))
    if (native) return native
  } catch (error) {
    status.failed = true
    logger.debug('[lyrics] native lyric unavailable', error)
  }
  try {
    return normalizeLyricResult(await musicSourceManager.getLyric(musicInfo, 5000, status))
  } catch (error) {
    status.failed = true
    logger.debug('[lyrics] custom lyric unavailable', error)
    return null
  }
}

function recordRetry(trackKey: string, failed: boolean): void {
  searchCache.set(retryKey(trackKey), true, failed ? FAILURE_RETRY_MS : PLAIN_RETRY_MS)
}

// 升级只能补充内容，不能用另一版本或残缺的轨道替换已有正文、译文。
function coversTrack(before: string | null, after: string | null): boolean {
  if (!before) return true
  if (!after) return false
  const old = parseLrcTrack(before)
  const next = parseLrcTrack(after)
  if (!old.lines.length) {
    const lines = next.lines.length ? next.lines : parsePlainText(after)
    const plain = parsePlainText(before)
    return plain.length === lines.length && plain.every((line, i) => line.text === lines[i].text)
  }
  let cursor = 0
  for (const line of next.lines) {
    const expected = old.lines[cursor]
    if (expected.time + old.offset === line.time + next.offset && expected.text === line.text) {
      if (++cursor === old.lines.length) return true
    }
  }
  return false
}

function scheduleUpgrade(musicInfo: MusicInfo, trackKey: string, cached: CachedLyric): void {
  if (cached.result.lxlyric || upgrades.has(trackKey) || searchCache.get(retryKey(trackKey))) return
  const snapshot = Object.freeze({ ...cached.result })
  const status = { failed: false }
  const task = Promise.resolve().then(() => fetchFromSources(musicInfo, status)).then(async next => {
    if (!next?.lxlyric || !coversTrack(snapshot.lyric, next.lyric) || !coversTrack(snapshot.tlyric, next.tlyric)) {
      recordRetry(trackKey, status.failed || !next)
      return
    }
    const pending = pendingLyric(trackKey)
    if (pending && pending !== cached.result) return
    searchCache.set(memoryKey(trackKey), next, MEMORY_LYRIC_TTL_MS)
    searchCache.delete(retryKey(trackKey))
    await persistLyricForMusic(musicInfo, trackKey, cached)
  }).catch(error => {
    recordRetry(trackKey, true)
    logger.warn('[lyrics] background upgrade failed', { trackKey, error })
  }).finally(() => upgrades.delete(trackKey))
  upgrades.set(trackKey, { promise: task, snapshot })
}

/** Web、Subsonic 和音频就绪回调共享精确取词，不等待落盘或按标题搜索。 */
function getPreciseLyric(musicInfo: MusicInfo, trackKey: string): Promise<CachedLyric | null> {
  const running = foreground.get(trackKey)
  if (running) return running
  const task = loadPreciseLyric(musicInfo, trackKey).finally(() => {
    invalidatedReads.delete(trackKey)
    foreground.delete(trackKey)
  })
  foreground.set(trackKey, task)
  return task
}

async function loadPreciseLyric(musicInfo: MusicInfo, trackKey: string): Promise<CachedLyric | null> {
  // 提交中只返回完整内存结果，不读取正在逐个替换的边车。
  const pending = pendingLyric(trackKey)
  if (pending && writes.has(trackKey)) return { result: pending }
  let { cached } = await inspectDisk(musicInfo, trackKey)
  while (invalidatedReads.delete(trackKey)) {
    const upgrade = upgrades.get(trackKey)
    if (upgrade) return { result: upgrade.snapshot }
    // 提交已经结束，丢弃可能跨版本的读取结果，重读整组文件。
    cached = (await inspectDisk(musicInfo, trackKey)).cached
  }
  const memory = pendingLyric(trackKey)
  if (cached) {
    if (memory && writes.has(trackKey)) return { result: memory }
    // 回滚或其他任务提交后，磁盘版本优先，不让过期的待写结果阻止下次升级。
    if (memory) searchCache.delete(memoryKey(trackKey))
    return cached
  }
  if (memory) return { result: memory }

  const missKey = `lyrics:precise-miss:${trackKey}`
  if (searchCache.get(missKey)) return null
  const status = { failed: false }
  const result = await fetchFromSources(musicInfo, status)
  if (!result) {
    searchCache.set(missKey, true, FAILURE_RETRY_MS)
    return null
  }
  if (!result.lxlyric) recordRetry(trackKey, status.failed)
  searchCache.set(memoryKey(trackKey), result, MEMORY_LYRIC_TTL_MS)
  return { result }
}

/** onCached 已在音频响应之外运行。等待取词和升级时不占用写入队列。 */
export async function cacheNativeLyricForMusic(musicInfo: MusicInfo): Promise<void> {
  const trackKey = getMusicAudioTrackKey(musicInfo)
  if (!upgrades.has(trackKey)) {
    const cached = await getPreciseLyric(musicInfo, trackKey)
    if (!cached || cached.paths) return
  }
  await upgrades.get(trackKey)?.promise
  await persistLyricForMusic(musicInfo, trackKey)
}

export async function fetchLyricForMusic(musicInfo: MusicInfo): Promise<LyricResult | null> {
  const trackKey = getMusicAudioTrackKey(musicInfo)
  const upgrade = upgrades.get(trackKey)
  if (upgrade) return upgrade.snapshot
  const cached = await getPreciseLyric(musicInfo, trackKey)
  if (cached) {
    scheduleUpgrade(musicInfo, trackKey, cached)
    if (!cached.paths && !upgrades.has(trackKey) && !writes.has(trackKey)) {
      void persistLyricForMusic(musicInfo, trackKey)
    }
    return cached.result
  }

  // 标题匹配不能成为音频边车或后台升级的输入。
  const titleKey = `lyrics:title:${trackKey}`
  const byTitle = searchCache.get(titleKey) as LyricResult | null
  if (byTitle) return byTitle
  const running = titleSearches.get(trackKey)
  if (running) return running
  const title = musicInfo.name || ''
  const task = fetchLyricsFromAPI(title, musicInfo.albumName || title, musicInfo.singer || '').then(text => {
    const fallback = normalizeLyricResult(text)
    if (fallback) searchCache.set(titleKey, fallback, TITLE_SEARCH_TTL_MS)
    return fallback
  }).finally(() => titleSearches.delete(trackKey))
  titleSearches.set(trackKey, task)
  return task
}

/**
 * 调用第三方歌词 API 获取 LRC 文本。
 * 优先使用 title + artist，避免同名歌曲命中错误歌词；缺失歌名时再降级使用专辑或歌手。
 */
async function fetchLyricsFromAPI(title: string, album: string, artist: string): Promise<string | null> {
  try {
    const params: Record<string, string> = {}
    const titleTrimmed = title.trim()
    const albumTrimmed = album.trim()
    const artistTrimmed = artist.trim()

    if (titleTrimmed) {
      params.title = titleTrimmed
      if (artistTrimmed) params.artist = artistTrimmed
    } else if (albumTrimmed && albumTrimmed !== '[Unknown Album]') {
      params.album = albumTrimmed
      if (artistTrimmed) params.artist = artistTrimmed
    } else if (artistTrimmed) {
      params.artist = artistTrimmed
    } else {
      return null
    }

    const url = `https://api.lrc.cx/lyrics?${new URLSearchParams(params).toString()}`
    logger.info('[lyrics] fetching from API:', url)

    const response = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    })

    if (!response.ok) {
      logger.warn('[lyrics] API returned status:', response.status)
      return null
    }

    const text = await response.text()
    if (!text || text.trim().length === 0) return null
    return text
  } catch (err) {
    logger.warn('[lyrics] API error:', err)
    return null
  }
}
