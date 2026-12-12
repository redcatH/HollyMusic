import fs from 'node:fs'
import fsp from 'node:fs/promises'

interface DownloadProgress {
  readonly downloadedBytes: number
  readonly done: boolean
  readonly error: Error | null
}

interface RangeSpec {
  start: number
  end: number
}

/** 解析 Range 头。null = 无 Range；'unsatisfiable' = 416；对象 = 有效范围 */
export function parseRange(rangeHeader: string | null, size: number): RangeSpec | 'unsatisfiable' | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null
  const spec = rangeHeader.slice(6).trim()
  if (spec.includes(',')) return null

  const m = spec.match(/^(\d*)-(\d*)$/)
  if (!m) return null

  const startRaw = m[1]
  const endRaw = m[2]

  let start: number
  let end: number

  if (startRaw === '' && endRaw === '') return null
  if (startRaw === '') {
    const n = parseInt(endRaw, 10)
    if (!Number.isFinite(n) || n <= 0) return null
    start = Math.max(0, size - n)
    end = size - 1
  } else if (endRaw === '') {
    start = parseInt(startRaw, 10)
    if (!Number.isFinite(start)) return null
    end = size - 1
  } else {
    start = parseInt(startRaw, 10)
    end = parseInt(endRaw, 10)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return null
    end = Math.min(end, size - 1)
  }

  if (start > size - 1) return 'unsatisfiable'
  if (start < 0) start = 0
  return { start, end }
}

/**
 * 把 Node fs.ReadStream 包装成 Web ReadableStream<Uint8Array>。
 *
 * 必要性：直接把 fs.ReadStream cast 成 ReadableStream 传给 Next.js Response，
 * 客户端拖动进度条取消请求时，undici 会调用 stream.cancel()；此时若底层
 * fs.ReadStream 已结束/关闭，再次 cancel/error 会抛
 * `TypeError: Invalid state: ReadableStream is already closed`（ERR_INVALID_STATE），
 * 成为 uncaughtException 导致进程告警甚至崩溃。
 *
 * 本包装：
 * 1. 用 Web ReadableStream 标准生命周期接管 pull/cancel
 * 2. cancel() 主动 destroy 底层 fs.ReadStream，吞掉后续 'error' 事件
 * 3. 底层 'error' 先于 'end' 触发时，通过 controller.error() 优雅传递给下游
 */
function wrapFileStream(nodeStream: fs.ReadStream): ReadableStream<Uint8Array> {
  // 底层流已绑定的 error 事件（防止 destroy 后再抛）
  let errored = false
  nodeStream.on('error', () => {
    errored = true
  })

  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on('data', chunk => {
        // backpressure：队列满时暂停，drain 后恢复
        if (!controller.desiredSize || controller.desiredSize <= 0) {
          nodeStream.pause()
          // drain 只在非 flowing 模式下触发，这里用 nextTick 恢复
          process.nextTick(() => nodeStream.resume())
        }
        // fs.ReadStream 的 chunk 是 Buffer（Uint8Array 子类），直接 enqueue
        controller.enqueue(chunk as Uint8Array)
      })
      nodeStream.on('end', () => {
        if (!errored) controller.close()
      })
      nodeStream.on('error', err => {
        controller.error(err)
      })
    },
    cancel() {
      // 客户端断连：销毁底层流，吞掉 destroy 触发的 error
      nodeStream.destroy()
    },
  })
}

export function buildPartialResponse(
  filePath: string,
  size: number,
  contentType: string,
  range: RangeSpec,
  isHead: boolean
): Response {
  const contentLength = range.end - range.start + 1
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Length': String(contentLength),
    'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  }
  if (isHead) return new Response(null, { status: 206, headers })
  const stream = fs.createReadStream(filePath, { start: range.start, end: range.end })
  return new Response(wrapFileStream(stream), { status: 206, headers })
}

/** 跟随流：轮询后台写入进度的间隔 */
const FOLLOW_POLL_INTERVAL_MS = 100

/** 跟随流：单次读取块大小 */
const FOLLOW_CHUNK_SIZE = 256 * 1024

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * 构造「跟随后台下载进度」的响应（serve() 缓存 miss 时使用）。
 *
 * 交付请求区间 [serveRange.start, serveRange.end] 的全部字节：
 * - 无 Range（isRangeRequest=false）→ 200 + Content-Length=完整大小
 * - 有 Range → 206 + Content-Range（完整区间，不截断）
 *
 * body 从磁盘增量读取，跟随 entry.downloadedBytes 推进：后台成功时读完区间
 * 并 close；失败时 error（客户端可感知失败并重试，而非保存残缺文件）。
 *
 * 并发要点：
 * - 每个响应持有独立 FileHandle 与各自 offset，多客户端读同一文件互不干扰；
 *   客户端断开（cancel）只关自己的句柄，不影响后台写入与缓存落盘
 * - downloadedBytes 仅在 writeStream.write 回调成功后递增（见 runDownload），
 *   读到的必是已落盘字节，无脏读
 * - 用轮询读 entry 属性而非 emitter 事件等待：runDownload 结束时会
 *   removeAllListeners()，事件监听被清掉会让跟随流永久悬挂
 */
export function buildFollowResponse(
  filePath: string,
  entry: DownloadProgress,
  size: number,
  contentType: string,
  serveRange: RangeSpec,
  isRangeRequest: boolean,
  isHead: boolean
): Response {
  const contentLength = serveRange.end - serveRange.start + 1
  const status = isRangeRequest ? 206 : 200
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Length': String(contentLength),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  }
  if (isRangeRequest) {
    headers['Content-Range'] = `bytes ${serveRange.start}-${serveRange.end}/${size}`
  }
  if (isHead) return new Response(null, { status, headers })

  // 已发送字节数（相对 serveRange.start）
  let sentBytes = 0
  // 惰性打开：无消费者时（HEAD / 响应被直接丢弃）不占文件句柄
  let openPromise: Promise<fsp.FileHandle> | null = null
  let handleClosed = false
  const getHandle = (): Promise<fsp.FileHandle> => {
    if (!openPromise) openPromise = fsp.open(filePath, 'r')
    return openPromise
  }
  const closeHandle = (): void => {
    handleClosed = true
    openPromise
      ?.then(fh => fh.close())
      .catch(() => {})
  }

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let fh: fsp.FileHandle
      try {
        fh = await getHandle()
        for (;;) {
          const available = Math.min(entry.downloadedBytes, serveRange.end + 1)
          const readStart = serveRange.start + sentBytes
          if (readStart < available) {
            const len = Math.min(FOLLOW_CHUNK_SIZE, available - readStart)
            const buf = Buffer.alloc(len)
            const { bytesRead } = await fh.read(buf, 0, len, readStart)
            if (bytesRead > 0) {
              controller.enqueue(buf.subarray(0, bytesRead))
              sentBytes += bytesRead
              return // 交还控制权，由流策略形成背压
            }
            // available 声称有数据但 read 返回 0（极端竞态）→ 落到下面轮询
          }
          if (sentBytes >= contentLength) {
            closeHandle()
            controller.close()
            return
          }
          if (entry.done) {
            closeHandle()
            // done 且无 error 时 downloadedBytes 必等于 size（runDownload 已校验），
            // 走到这里说明未收满，防御性按失败处理
            const reason =
              entry.error ?? new Error(`缓存数据不完整: ${entry.downloadedBytes}/${size}`)
            throw reason
          }
          if (handleClosed) return // 客户端已取消
          await sleep(FOLLOW_POLL_INTERVAL_MS)
        }
      } catch (e) {
        closeHandle()
        try {
          controller.error(e)
        } catch {
          // 流已被客户端取消（enqueue/close 抛 Invalid state）→ 静默退出
        }
      }
    },
    cancel() {
      closeHandle()
    },
  })

  return new Response(stream, { status, headers })
}

export function buildFullResponse(
  filePath: string,
  size: number,
  contentType: string,
  isHead: boolean
): Response {
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'Content-Length': String(size),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  }
  if (isHead) return new Response(null, { status: 200, headers })
  const stream = fs.createReadStream(filePath)
  return new Response(wrapFileStream(stream), { status: 200, headers })
}

export function buildUnsatisfiable(size: number): Response {
  return new Response(null, {
    status: 416,
    headers: { 'Content-Range': `bytes */${size}` },
  })
}
