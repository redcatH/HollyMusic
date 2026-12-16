/**
 * 音频服务核心模块（2026-08 重构）。
 *
 * 设计原则（替代旧 lib/server/audio-cache）：
 * 1. DB 只记录「已完整下载」的文件；进行中状态只存内存 Map
 * 2. 多用户并发同一首歌 → 内存 Map 去重，上游只打 1 次
 * 3. 所有客户端从磁盘文件读，互不干扰；支持 Range seek
 * 4. seek 超出已下载部分 → 等待下载推进（最长 15 秒）→ 超时返回 503 + Retry-After
 * 5. 完整交付语义：请求区间的字节全部交付——miss 时 body 跟随磁盘写入进度
 *    流式发送（无 Range → 200 完整文件；Range → 206 完整区间），不按当前
 *    已下载字节数截断（截断会让下载类客户端把开头片段当完整文件保存）
 * 6. 下载失败 → 删文件 + 删 Map entry（不留半成品，下次重下）；已建立的
 *    跟随流随之 error，客户端可感知失败并重试
 * 7. 磁盘超配额 → LRU 清理 lastAccessAt 最老的
 *
 * 环境变量（仅 3 个）：
 * - ENABLE_FILE_CACHE       总开关，false 时流式透传上游（不缓存、不支持 seek）
 * - AUDIO_CACHE_DIR         缓存根目录
 * - AUDIO_CACHE_QUOTA_GB    磁盘配额（GB）
 */

import { getAudioServeConfig, readInt, resolvePaths, type ResolvedPaths } from '@/lib/server/audio-cache-config'
import {
  buildFollowResponse, buildFullResponse, buildPartialResponse, buildUnsatisfiable, parseRange,
} from '@/lib/server/audio-response'
import fs from 'fs'
import fsp from 'fs/promises'
import path from 'path'
import { EventEmitter } from 'events'
import { prisma } from '@/lib/db'
import { logger } from '@/lib/logger'
import { checkTrialAudio } from '@/lib/server/audio-integrity'
import { formatFlacSpec } from '@/lib/server/flac-info'
import { buildUpstreamHeaders } from '@/lib/server/download-utils'
import { PLAYBACK_AUDIO_SPEC_HEADER, PLAYBACK_ERROR_HEADER } from '@/lib/playback-protocol'
import { describePlaybackError, PlaybackError } from '@/lib/server/playback-diagnostics'
import {
  getLyricSidecarPath,
  getTranslationLyricSidecarPath,
  getWordLyricSidecarPath,
  isLyricSidecarPath,
} from '@/lib/server/lyric-cache'

export interface AudioUpstream { url: string; contentType: string; audioSpec?: string }
type AudioUpstreamResolver = () => Promise<string | AudioUpstream>

export { getAudioServeConfig, resolvePaths, _resetAudioServeConfigForTest, type AudioServeConfig, type ResolvedPaths } from '@/lib/server/audio-cache-config'

// ============================================================================
// 内存进行中任务表（多用户去重核心）
// ============================================================================

interface InflightEntry {
  /** 上游声明的总大小（fetch header 后才有，初始 null） */
  size: number | null
  /** 已落盘字节数 */
  downloadedBytes: number
  /** contentType */
  contentType: string | null
  audioSpec?: string
  /** 已知路径（fetch header 后 resolve） */
  paths: ResolvedPaths | null
  /** 是否已完成（用于 close 后清理） */
  done: boolean
  /** 错误（done=true 且 error 非 null 表示失败） */
  error: Error | null
  /** 进度事件总线 */
  emitter: EventEmitter
}

class AudioServe {
  /** 进行中任务表：cacheKey → entry */
  private inflight = new Map<string, InflightEntry>()
  /** seek 等待超时 */
  private readonly seekTimeoutMs = 15_000
  /** 503 后建议的重试间隔 */
  private readonly retryAfterSec = 3
  /** 上游 stall 超时（覆盖 fetch header + body 全程，无进展即 abort；默认 30s） */
  private readonly fetchTimeoutMs = 30_000
  /** 上游 URL 解析超时（AUDIO_CACHE_READINESS_TIMEOUT_MS，默认 20s） */
  private readonly resolveTimeoutMs = readInt('AUDIO_CACHE_READINESS_TIMEOUT_MS', 20_000, 1_000)
  /** waitForReadiness 兜底超时（防御纵深；正常情况 resolver/fetch 超时先触发并清理 entry） */
  private readonly readinessFallbackMs = 60_000
  /** 已通过试听校验的 cacheKey（避免每次缓存命中都重复解析文件时长） */
  private readonly verifiedKeys = new Set<string>()
  /** verifiedKeys 上限：超过后整体清空（粗粒度防泄漏，重新校验一遍代价可接受） */
  private static readonly VERIFIED_KEYS_LIMIT = 10_000
  /** 初始化幂等 */
  private initPromise: Promise<void> | null = null

  // --------------------------------------------------------------------------
  // 初始化
  // --------------------------------------------------------------------------

  /** 惰性初始化（创建缓存根目录 + 启动清理）。幂等。 */
  ensureInitialized(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.doInit().catch(e => {
        this.initPromise = null
        logger.error('[AudioServe] 初始化失败:', e)
        throw e
      })
    }
    return this.initPromise
  }

  private async doInit(): Promise<void> {
    const cfg = getAudioServeConfig()
    if (!cfg.enabled) {
      logger.info('[AudioServe] 已禁用（ENABLE_FILE_CACHE=false），将流式透传上游')
      return
    }
    await fsp.mkdir(cfg.cacheDir, { recursive: true })
    logger.info(
      `[AudioServe] 初始化完成 | 目录=${cfg.cacheDir} | 配额=${(cfg.quotaBytes / 1024 / 1024 / 1024).toFixed(1)}GB`
    )
  }

  // --------------------------------------------------------------------------
  // 主入口
  // --------------------------------------------------------------------------

  /**
   * serve 一个音频请求。
   *
   * @param opts.cacheKey     缓存键 `${source}:${songmid}:${quality}`
   * @param opts.upstreamUrlResolver  惰性解析上游 URL 的函数（仅在 miss 时调用）
   * @param opts.rangeHeader  请求的 Range 头（null 表示无 Range）
   * @param opts.isHead       HEAD 请求只返回头
   * @param opts.intervalSec  期望时长（秒，来自歌曲元数据 interval）。用于试听
   *                          片段判定：下载完成后实际时长相差太远则不落库
   *                          （详见 lib/server/audio-integrity.ts）
   */
  async serve(opts: {
    cacheKey: string
    upstreamUrlResolver: AudioUpstreamResolver
    rangeHeader: string | null
    isHead: boolean
    intervalSec: number
    /** 音频完整写入缓存后触发的后台任务；失败不影响音频交付。 */
    onCached?: () => Promise<void>
  }): Promise<Response> {
    const cfg = getAudioServeConfig()

    // 总开关关闭 → 流式透传（不缓存、不支持 seek）
    if (!cfg.enabled) {
      const upstream = await opts.upstreamUrlResolver()
      return this.passthroughUpstream(upstream, opts.rangeHeader, opts.isHead)
    }

    // 1. 已完整缓存 → 本地 Range（任意 seek）
    const complete = await this.tryServeFromDisk(
      opts.cacheKey,
      opts.rangeHeader,
      opts.isHead,
      opts.intervalSec
    )
    if (complete) {
      this.runPostCacheTask(opts.cacheKey, opts.onCached)
      return complete
    }

    // 2. 进行中 → attach 到现有 entry
    // 3. miss    → 创建 entry 并启动后台下载
    let entry = this.inflight.get(opts.cacheKey)
    if (!entry) {
      entry = await this.startDownload(
        opts.cacheKey,
        opts.upstreamUrlResolver,
        opts.intervalSec,
        opts.onCached
      )
    }

    // 4. 等待 size 已知（fetch header 返回）—— 上游 hang 时这里有上限
    const ready = await this.waitForReadiness(entry)
    if (!ready) {
      return this.build503('上游响应超时（fetch header 未返回）')
    }

    // 失败的 entry
    if (entry.error instanceof Error) {
      return this.build502(entry.error)
    }

    // 无 Content-Length → passthrough（无法 seek，给客户端顺序流）
    if (entry.size === null) {
      // 此分支理论上不会触发：startDownload 时若发现无 CL，会直接 resolve response 给首个客户端
      // 但为防外部调用顺序异常，兜底返回 503
      return this.build503('上游未返回 Content-Length，无法缓存')
    }

    // 5. 计算 serve 范围
    const size = entry.size
    const range = parseRange(opts.rangeHeader, size)
    if (range === 'unsatisfiable') return buildUnsatisfiable(size)

    const serveRange = range === null ? { start: 0, end: size - 1 } : range

    // 6. 若 start 超出已下载 → 等下载推进
    if (serveRange.start >= entry.downloadedBytes && !entry.done) {
      const ok = await this.waitForBytes(entry, serveRange.start + 1)
      if (!ok) {
        logger.warn(
          `[AudioServe] seek 超时 ${opts.cacheKey} @ ${serveRange.start} (已下载 ${entry.downloadedBytes})`
        )
        return this.build503Retry(`seek 到 ${serveRange.start} 等待超时`)
      }
    }

    // 7. 下载失败
    // 注意：用类型断言绕过 TS 对对象属性的过度窄化（前面 if-return 后 TS 认为 entry.error 是 null，
    // 但 await waitForBytes 后 entry.error 实际可能被设置）
    const failureErr = entry.error as Error | null
    if (failureErr) {
      return this.build502(failureErr)
    }

    // 8. 找到实际可读文件路径（entry done 后可能 rename 过）
    const filePath = entry.paths!.filePath
    if (!(await fileExists(filePath))) {
      // 文件丢失（极端情况：entry 刚 close + LRU 删了）
      return this.build503('缓存文件丢失，请重试')
    }

    // 刷新 lastAccessAt（DB）
    void this.touchAccess(opts.cacheKey)

    // 9. 跟随交付请求区间的全部字节（见设计原则 5）：
    //    无 Range → 200 完整文件；Range → 206 完整区间。
    //    body 从磁盘增量读取，跟随 downloadedBytes 推进；上游失败时流 error。
    const response = buildFollowResponse(
      filePath,
      entry,
      size,
      entry.contentType || 'audio/mpeg',
      serveRange,
      range !== null,
      opts.isHead
    )
    if (entry.audioSpec) response.headers.set(PLAYBACK_AUDIO_SPEC_HEADER, entry.audioSpec)
    return response
  }

  // --------------------------------------------------------------------------
  // 已完整缓存分支
  // --------------------------------------------------------------------------

  private async tryServeFromDisk(
    cacheKey: string,
    rangeHeader: string | null,
    isHead: boolean,
    intervalSec: number
  ): Promise<Response | null> {
    try {
      const record = await prisma.audioCache.findUnique({ where: { cacheKey } })
      if (!record || !record.size) return null

      const filePath = path.join(getAudioServeConfig().cacheDir, record.filePath)
      if (!(await fileExists(filePath))) {
        // 文件丢失（手动删除 / 磁盘故障）→ 删 DB 记录，回退到 miss
        logger.warn(`[AudioServe] complete 文件丢失，删除记录: ${cacheKey}`)
        await prisma.audioCache.delete({ where: { cacheKey } }).catch(() => {})
        return null
      }

      // 存量自愈：历史版本可能已把试听片段落库（试听能正常播放，不会触发
      // 前端错误处理）。命中时校验真实时长，发现不完整 → 删记录删文件 →
      // 回 miss 重新解析（后台换可用源后即拉到完整版并重新入库）
      if (!this.verifiedKeys.has(cacheKey)) {
        const trialCheck = await checkTrialAudio(filePath, intervalSec)
        if (trialCheck.trial) {
          logger.warn(
            `[AudioServe] 缓存命中试听片段，删除缓存: ${cacheKey} ` +
              `实际=${trialCheck.actualSec?.toFixed(0)}s 期望=${intervalSec}s`
          )
          await prisma.audioCache.delete({ where: { cacheKey } }).catch(() => {})
          // Windows 下文件被并发读者占用时删除失败 → 成为孤儿，由孤儿扫描回收
          await removeAudioCacheFiles(filePath)
          return null
        }
        this.rememberVerifiedKey(cacheKey)
      }

      void this.touchAccess(cacheKey)

      const size = record.size
      const contentType = record.contentType || 'audio/mpeg'
      const range = parseRange(rangeHeader, size)
      if (range === 'unsatisfiable') return buildUnsatisfiable(size)
      const response = range === null ? buildFullResponse(filePath, size, contentType, isHead)
        : buildPartialResponse(filePath, size, contentType, range, isHead)
      if (isHead && contentType === 'audio/flac') {
        const file = await fsp.open(/* turbopackIgnore: true */ filePath, 'r')
        try {
          const header = Buffer.alloc(22)
          const { bytesRead } = await file.read(header)
          const spec = formatFlacSpec(header.subarray(0, bytesRead))
          if (spec) response.headers.set(PLAYBACK_AUDIO_SPEC_HEADER, spec)
        } finally { await file.close() }
      }
      return response
    } catch (e) {
      logger.error(`[AudioServe] tryServeFromDisk 失败 ${cacheKey}:`, e)
      return null
    }
  }

  /** 记录已通过试听校验的 cacheKey；超上限整体清空（重新校验代价可接受） */
  private rememberVerifiedKey(cacheKey: string): void {
    if (this.verifiedKeys.size >= AudioServe.VERIFIED_KEYS_LIMIT) {
      this.verifiedKeys.clear()
    }
    this.verifiedKeys.add(cacheKey)
  }

  // --------------------------------------------------------------------------
  // 下载启动（fetch header 后才知道 size 和 contentType）
  // --------------------------------------------------------------------------

  private async startDownload(
    cacheKey: string,
    upstreamUrlResolver: AudioUpstreamResolver,
    intervalSec: number,
    onCached?: () => Promise<void>
  ): Promise<InflightEntry> {
    // 同步占位，保证并发请求只创建一个 entry（多用户去重核心）
    const entry: InflightEntry = {
      size: null,
      downloadedBytes: 0,
      contentType: null,
      paths: null,
      done: false,
      error: null,
      emitter: new EventEmitter(),
    }
    this.inflight.set(cacheKey, entry)

    // 后台异步执行（不阻塞调用方）
    void this.runDownload(cacheKey, entry, upstreamUrlResolver, intervalSec, onCached).catch(e => {
      // 防御纵深：runDownload 内部已 catch，正常不会到这里；
      // 但 emit('error') 在无监听者时会同步抛出（EventEmitter 语义），
      // 避免演变为 unhandled rejection 崩溃进程
      logger.error(`[AudioServe] runDownload 未捕获错误 ${cacheKey}:`, e)
    })

    // 后台触发 LRU 检查（新增一条下载，可能需要清理）
    void this.maybeCollect()

    return entry
  }

  private async runDownload(
    cacheKey: string,
    entry: InflightEntry,
    upstreamUrlResolver: AudioUpstreamResolver,
    intervalSec: number,
    onCached?: () => Promise<void>
  ): Promise<void> {
    let stallTimer: NodeJS.Timeout | null = null
    try {
      // ① URL 解析：洛雪脚本挂起时不再永久卡死（inflight entry 也不残留）
      const upstream = await this.withTimeout(
        upstreamUrlResolver(),
        this.resolveTimeoutMs,
        '解析上游 URL 超时',
      )
      const controller = new AbortController()
      stallTimer = setTimeout(() => controller.abort(), this.fetchTimeoutMs)
      if (stallTimer.unref) stallTimer.unref()
      // stall 超时覆盖 fetch header + body 全程：每次有新数据进展就续期
      const refreshTimer = () => stallTimer?.refresh()

      let resp: Response
      try {
        resp = await fetch(typeof upstream === 'string' ? upstream : upstream.url, {
          signal: controller.signal,
          headers: typeof upstream === 'string'
            ? { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
            : buildUpstreamHeaders(upstream.url),
        })
      } catch (e) {
        throw e
      }
      // fetch 返回后 stallTimer 保留，继续覆盖 body 读取阶段
      refreshTimer()

      if (!resp.ok) {
        void resp.body?.cancel().catch(() => {})
        throw new Error(`upstream ${resp.status} ${resp.statusText}`)
      }

      const cl = resp.headers.get('content-length')
      const size = cl ? parseInt(cl, 10) : NaN
      entry.contentType = typeof upstream === 'string' ? resp.headers.get('content-type') : upstream.contentType
      if (typeof upstream !== 'string') entry.audioSpec = upstream.audioSpec

      // 无 Content-Length → 无法缓存，直接 passthrough 给首个客户端
      // 但本设计的 serve() 走的是「全部从磁盘读」语义，不支持 passthrough 分支
      // 故这里把 body 消费掉 + 把 entry 标记成 error，让调用方走 503 重试逻辑
      // （极端情况，上游 API 一般都返回 CL）
      if (!Number.isFinite(size) || size <= 0) {
        // 消费 body 释放连接
        await resp.body?.cancel().catch(() => {})
        throw new Error('上游未返回 Content-Length，无法缓存（建议启用透传模式）')
      }

      entry.size = size
      entry.paths = resolvePaths(cacheKey, entry.contentType)
      await fsp.mkdir(entry.paths.shardDir, { recursive: true })

      logger.debug(
        `[AudioServe] start ${cacheKey} size=${size} type=${entry.contentType}`
      )

      // 边下边写盘
      const writeStream = fs.createWriteStream(entry.paths.filePath)
      const reader = resp.body?.getReader()
      if (!reader) throw new Error('upstream body empty')

      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          // 每收到一块数据就续期 stall 定时器（慢速但持续的下载不误杀）
          refreshTimer()
          await new Promise<void>((resolve, reject) => {
            writeStream.write(value, err => (err ? reject(err) : resolve()))
          })
          entry.downloadedBytes += value.length
          entry.emitter.emit('progress', entry.downloadedBytes)
        }
      } finally {
        await reader.cancel().catch(() => {})
      }

      await new Promise<void>((resolve, reject) => {
        writeStream.end((err: Error | null) => (err ? reject(err) : resolve()))
      })

      // 校验大小
      if (entry.downloadedBytes !== entry.size) {
        logger.warn(
          `[AudioServe] size mismatch: expected ${entry.size}, got ${entry.downloadedBytes}`
        )
        // 删除半成品文件
        await fsp.unlink(entry.paths.filePath).catch(() => {})
        throw new Error(`下载不完整：${entry.downloadedBytes}/${entry.size}`)
      }

      // 试听片段不落库：解析实际时长与期望时长对比，相差太远仅跳过缓存
      // 写入，交付不受影响（用户可正常试听）。文件不主动删除（避免与并发
      // 读者冲突），自然成为孤儿交由孤儿扫描回收；下次播放 miss 重新拉取，
      // 后台换可用源后拿到完整版才会入库。
      const trialCheck = await checkTrialAudio(entry.paths.filePath, intervalSec)
      if (trialCheck.trial) {
        logger.warn(
          `[AudioServe] 试听片段不落库: ${cacheKey} ` +
            `实际=${trialCheck.actualSec?.toFixed(0)}s 期望=${intervalSec}s`
        )
      } else {
        // 写入 DB（complete）
        await prisma.audioCache.upsert({
          where: { cacheKey },
          create: {
            cacheKey,
            filePath: entry.paths.relativeFilePath,
            size,
            contentType: entry.contentType,
          },
          update: {
            filePath: entry.paths.relativeFilePath,
            size,
            contentType: entry.contentType,
            lastAccessAt: new Date(),
          },
        })
        this.runPostCacheTask(cacheKey, onCached)
      }

      entry.done = true
      entry.emitter.emit('complete', entry.downloadedBytes)
      logger.debug(`[AudioServe] complete ${cacheKey}`)
    } catch (e) {
      entry.error = e instanceof Error ? e : new Error(String(e))
      entry.done = true
      entry.emitter.emit('error', entry.error)
      logger.warn('[AudioServe] 音频流失败', { cacheKey, ...describePlaybackError(entry.error) })
    } finally {
      if (stallTimer) clearTimeout(stallTimer)
      // 完成（成功或失败）后从 Map 移除
      // - 成功 → DB 已是事实来源，新请求查 DB 命中
      // - 失败 → 下次请求重新 startDownload
      this.inflight.delete(cacheKey)
      entry.emitter.removeAllListeners()
    }
  }

  /** 后台执行缓存关联任务（如精确歌词落盘），不阻塞音频响应。 */
  private runPostCacheTask(cacheKey: string, task?: () => Promise<void>): void {
    if (!task) return
    void task().catch(error => {
      logger.warn(`[AudioServe] 缓存后任务失败 ${cacheKey}:`, error)
    })
  }

  // --------------------------------------------------------------------------
  // 等待机制
  // --------------------------------------------------------------------------

  /** 等 size 已知（fetch header 返回）。带兜底超时（正常由 resolver/fetch 超时先触发并清理 entry） */
  private waitForReadiness(entry: InflightEntry): Promise<boolean> {
    if (entry.size !== null || entry.error) return Promise.resolve(true)
    return new Promise(resolve => {
      let timer: NodeJS.Timeout | null = null
      const onReady = () => {
        cleanup()
        resolve(true)
      }
      const onError = () => {
        cleanup()
        resolve(true) // error 也算 ready，让调用方走 error 分支
      }
      const cleanup = () => {
        if (timer) clearTimeout(timer)
        entry.emitter.off('progress', onReady)
        entry.emitter.off('complete', onError)
        entry.emitter.off('error', onError)
      }
      // 兜底：resolver(20s) + fetch(30s) + 余量；正常情况 runDownload 侧超时先触发
      timer = setTimeout(() => {
        cleanup()
        resolve(false)
      }, this.readinessFallbackMs)
      // progress 首次触发即表示 size 已知
      entry.emitter.once('progress', onReady)
      entry.emitter.once('error', onError)
      entry.emitter.once('complete', onError)
    })
  }

  /** 等下载推进到 target 字节。超时返回 false。 */
  private waitForBytes(entry: InflightEntry, target: number): Promise<boolean> {
    if (entry.downloadedBytes >= target) return Promise.resolve(true)
    if (entry.done) return Promise.resolve(entry.downloadedBytes >= target)

    return new Promise(resolve => {
      let settled = false
      const finish = (ok: boolean) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        entry.emitter.off('progress', onProgress)
        entry.emitter.off('complete', onComplete)
        entry.emitter.off('error', onError)
        resolve(ok)
      }
      const timer = setTimeout(() => finish(false), this.seekTimeoutMs)
      const onProgress = (downloaded: number) => {
        if (downloaded >= target) finish(true)
      }
      const onComplete = () => finish(entry.downloadedBytes >= target)
      const onError = () => finish(false)
      entry.emitter.on('progress', onProgress)
      entry.emitter.on('complete', onComplete)
      entry.emitter.on('error', onError)
    })
  }

  /** 给 Promise 加超时的通用辅助（超时后 reject，定时器清理） */
  private async withTimeout<T>(p: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout | null = null
    try {
      return await Promise.race([
        p,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`${label}（${Math.round(timeoutMs / 1000)}s）`)), timeoutMs)
        }),
      ])
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  // --------------------------------------------------------------------------
  // passthrough（ENABLE_FILE_CACHE=false）
  // --------------------------------------------------------------------------

  private async passthroughUpstream(
    upstream: string | AudioUpstream,
    rangeHeader: string | null,
    isHead: boolean,
  ): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.fetchTimeoutMs)
    if (timer.unref) timer.unref()
    let resp: Response
    try {
      resp = await fetch(typeof upstream === 'string' ? upstream : upstream.url, {
        method: isHead ? 'HEAD' : 'GET',
        signal: controller.signal,
        headers: {
          ...(typeof upstream === 'string'
            ? { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
            : buildUpstreamHeaders(upstream.url)),
          ...(rangeHeader ? { Range: rangeHeader } : {}),
        },
      })
    } finally {
      // 仅覆盖 header 阶段；body 交给运行时流转（与透传语义一致）
      clearTimeout(timer)
    }
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
    const ct = resp.ok && typeof upstream !== 'string' ? upstream.contentType : resp.headers.get('content-type')
    if (ct) headers['Content-Type'] = ct
    if (resp.ok && typeof upstream !== 'string' && upstream.audioSpec) headers[PLAYBACK_AUDIO_SPEC_HEADER] = upstream.audioSpec
    const cl = resp.headers.get('content-length')
    if (cl) headers['Content-Length'] = cl
    for (const name of ['Content-Range', 'Accept-Ranges', 'ETag', 'Last-Modified']) {
      const value = resp.headers.get(name)
      if (value) headers[name] = value
    }
    return new Response(isHead ? null : resp.body, { status: resp.status, headers })
  }

  // --------------------------------------------------------------------------
  // LRU 清理
  // --------------------------------------------------------------------------

  /** 触发一次 LRU 检查（达配额 80% 时清理到 70%） */
  private async maybeCollect(): Promise<void> {
    try {
      const cfg = getAudioServeConfig()
      const current = await this.getCurrentBytes()
      const high = cfg.quotaBytes * 0.8
      const low = cfg.quotaBytes * 0.7
      if (current < high) return

      logger.info(
        `[AudioServe] LRU 触发：当前 ${(current / 1024 / 1024).toFixed(1)}MB，清理到 ${((low / 1024 / 1024) / 1024).toFixed(1)}GB`
      )
      await this.collectGarbage(low)
    } catch (e) {
      logger.error('[AudioServe] LRU 清理失败:', e)
    }
  }

  /** 当前磁盘缓存总字节（DB 聚合） */
  async getCurrentBytes(): Promise<number> {
    const agg = await prisma.audioCache.aggregate({ _sum: { size: true } })
    return agg._sum.size ?? 0
  }

  /**
   * 清理到 targetBytes：按 lastAccessAt 升序删除最老的。
   * 同步删 DB 记录与磁盘文件。
   */
  async collectGarbage(targetBytes: number): Promise<{ deleted: number; bytesFreed: number }> {
    const cfg = getAudioServeConfig()
    let current = await this.getCurrentBytes()
    if (current <= targetBytes) return { deleted: 0, bytesFreed: 0 }

    let deleted = 0
    let bytesFreed = 0

    // 分批扫描，避免一次拉太多
    while (current > targetBytes) {
      const batch = await prisma.audioCache.findMany({
        orderBy: { lastAccessAt: 'asc' },
        take: 50,
      })
      if (batch.length === 0) break

      for (const row of batch) {
        const filePath = path.join(cfg.cacheDir, row.filePath)
        await removeAudioCacheFiles(filePath)
        await prisma.audioCache.delete({ where: { cacheKey: row.cacheKey } }).catch(() => {})
        deleted++
        bytesFreed += row.size ?? 0
        current -= row.size ?? 0
        if (current <= targetBytes) break
      }
    }

    if (deleted > 0) {
      logger.info(`[AudioServe] LRU 清理：删除 ${deleted} 个文件，释放 ${bytesFreed} 字节`)
    }
    return { deleted, bytesFreed }
  }

  // --------------------------------------------------------------------------
  // 辅助
  // --------------------------------------------------------------------------

  /** 刷新 DB 中 lastAccessAt（serve 命中时调用，LRU 依据） */
  private async touchAccess(cacheKey: string): Promise<void> {
    try {
      await prisma.audioCache.update({
        where: { cacheKey },
        data: { lastAccessAt: new Date() },
      })
    } catch {
      // 记录可能已被 LRU 删，忽略
    }
  }

  private build503(message: string): Response {
    return new Response(
      JSON.stringify({ success: false, error: { code: 'READINESS_TIMEOUT', message } }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    )
  }

  private build503Retry(message: string): Response {
    return new Response(
      JSON.stringify({ success: false, error: { code: 'SEEK_TIMEOUT', message } }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'Retry-After': String(this.retryAfterSec),
        },
      }
    )
  }

  private build502(error: Error): Response {
    return new Response(
      JSON.stringify({ success: false, error: { code: 'UPSTREAM_FAILED', message: describePlaybackError(error).message } }),
      { status: 502, headers: {
        'Content-Type': 'application/json',
        [PLAYBACK_ERROR_HEADER]: error instanceof PlaybackError ? error.code : 'AUDIO_STREAM_FAILED',
      } }
    )
  }
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await fsp.access(p)
    return true
  } catch {
    return false
  }
}

/** 删除音频缓存及其同目录的歌词边车文件。 */
async function removeAudioCacheFiles(audioFilePath: string): Promise<void> {
  await Promise.all([
    fsp.unlink(audioFilePath).catch(() => {}),
    fsp.unlink(getLyricSidecarPath(audioFilePath)).catch(() => {}),
    fsp.unlink(getWordLyricSidecarPath(audioFilePath)).catch(() => {}),
    fsp.unlink(getTranslationLyricSidecarPath(audioFilePath)).catch(() => {}),
  ])
}

// ============================================================================
// 全局单例
// ============================================================================

export const audioServe = new AudioServe()

// ============================================================================
// 上层接口（供 admin/cache 路由与 clear 路由调用）
// ============================================================================

/** 统计：磁盘缓存总数与字节 */
export async function getStats(): Promise<{
  total: number
  totalBytes: number
}> {
  try {
    const [total, agg] = await Promise.all([
      prisma.audioCache.count(),
      prisma.audioCache.aggregate({ _sum: { size: true } }),
    ])
    return {
      total,
      totalBytes: agg._sum.size ?? 0,
    }
  } catch (e) {
    logger.error('[AudioServe] getStats 失败:', e)
    return { total: 0, totalBytes: 0 }
  }
}

/** 清空所有音频缓存（DB + 文件） */
export async function clearAllAudioCache(): Promise<{ count: number; bytes: number } | null> {
  try {
    const cfg = getAudioServeConfig()
    const all = await prisma.audioCache.findMany({ select: { filePath: true, size: true } })
    let bytes = 0
    for (const row of all) {
      const fp = path.join(cfg.cacheDir, row.filePath)
      await removeAudioCacheFiles(fp)
      bytes += row.size ?? 0
    }
    const result = await prisma.audioCache.deleteMany({})
    return { count: result.count, bytes }
  } catch (e) {
    logger.error('[AudioServe] clearAllAudioCache 失败:', e)
    return null
  }
}

export interface OrphanFile {
  absolutePath: string
  relativePath: string
  size: number
}

/**
 * 扫描孤儿文件：磁盘上存在但 DB 无记录的文件。
 * 新设计里 DB 即事实来源，孤儿即"DB 已删但文件还在"的残留。
 */
export async function scanOrphanFiles(): Promise<{ count: number; bytes: number; orphans: OrphanFile[] }> {
  const cfg = getAudioServeConfig()
  const orphans: OrphanFile[] = []

  if (!(await fileExists(cfg.cacheDir))) {
    return { count: 0, bytes: 0, orphans: [] }
  }

  // DB 中所有 relativePath
  const records = await prisma.audioCache.findMany({ select: { filePath: true } })
  const known = new Set(records.map(r => r.filePath))

  // 遍历磁盘
  async function walk(dir: string) {
    const entries = await fsp.readdir(dir, { withFileTypes: true })
    for (const e of entries) {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        await walk(full)
      } else if (e.isFile()) {
        const rel = path.relative(cfg.cacheDir, full).split(path.sep).join('/')
        if (isLyricSidecarPath(rel)) continue
        if (!known.has(rel)) {
          try {
            const stat = await fsp.stat(full)
            orphans.push({ absolutePath: full, relativePath: rel, size: stat.size })
          } catch {
            // 文件可能被并发删
          }
        }
      }
    }
  }

  await walk(cfg.cacheDir).catch(() => {})

  const bytes = orphans.reduce((s, o) => s + o.size, 0)
  return { count: orphans.length, bytes, orphans }
}

/** 删除指定的孤儿文件（来自 scanOrphanFiles 结果） */
export async function deleteOrphanFiles(
  orphans: OrphanFile[]
): Promise<{ deleted: number; bytes: number }> {
  let deleted = 0
  let bytes = 0
  for (const o of orphans) {
    await fsp.unlink(o.absolutePath).catch(() => {})
    deleted++
    bytes += o.size
  }
  return { deleted, bytes }
}

// ============================================================================
// 惰性初始化触发（首次 import 时排队，route 调用 ensureInitialized 再等待）
// ============================================================================

void audioServe.ensureInitialized()
