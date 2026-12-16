import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import path from 'path'
import { searchCache } from '@/lib/cache-manager'
import type { MusicInfo } from '@/lib/types/music'

const { findMany, getLyric, fetchNativeLyric, access, readFile, copyFile, writeFile, rename, unlink } = vi.hoisted(() => ({
  findMany: vi.fn(),
  getLyric: vi.fn(),
  fetchNativeLyric: vi.fn(),
  access: vi.fn(),
  readFile: vi.fn(),
  copyFile: vi.fn(),
  writeFile: vi.fn(),
  rename: vi.fn(),
  unlink: vi.fn(),
}))

vi.mock('@/lib/audio-serve', () => ({
  getAudioServeConfig: () => ({ enabled: true, cacheDir: '/audio-cache' }),
}))

vi.mock('@/lib/db', () => ({
  prisma: { audioCache: { findMany } },
  getStorageSongmidForMusicInfo: (musicInfo: MusicInfo) => musicInfo.source === 'kg' ? musicInfo.hash ?? musicInfo.songmid : musicInfo.songmid,
}))
vi.mock('@/lib/music-source-manager', () => ({ musicSourceManager: { getLyric } }))
vi.mock('@/lib/server/music-lyric', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/server/music-lyric')>(), fetchNativeLyric,
}))
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

vi.mock('fs/promises', () => {
  const api = { access, readFile, copyFile, writeFile, rename, unlink }
  return { default: api, ...api }
})

const { cacheNativeLyricForMusic, fetchLyricForMusic } = await import('./lyrics')

const song: MusicInfo = {
  source: 'qs', songmid: '123', name: '测试歌曲', singer: '测试歌手',
  interval: '03:00', types: [], _types: {}, typeUrl: {},
}

beforeEach(() => {
  vi.resetAllMocks()
  searchCache.clear()
  access.mockResolvedValue(undefined)
  copyFile.mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }))
  readFile.mockRejectedValue(new Error('sidecar missing'))
  fetchNativeLyric.mockResolvedValue(null)
})

const settle = () => new Promise<void>(resolve => setImmediate(resolve))

afterEach(async () => {
  vi.useRealTimers()
  await settle()
  vi.unstubAllGlobals()
})

describe('cacheNativeLyricForMusic', () => {
  it('原生接口无结果时，将渠道音源脚本返回的歌词写入缓存音频同级 .lrc', async () => {
    findMany.mockResolvedValue([{ filePath: 'aa/song.flac' }])
    getLyric.mockResolvedValue({ lyric: '[00:01.00]渠道歌词', tlyric: null })
    writeFile.mockResolvedValue(undefined)
    rename.mockResolvedValue(undefined)
    unlink.mockResolvedValue(undefined)

    await cacheNativeLyricForMusic(song)

    const lyricPath = path.resolve('/audio-cache', 'aa', 'song.lrc')
    const tempPathPrefix = `${lyricPath}.tmp-`

    expect(getLyric).toHaveBeenCalled()
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { cacheKey: { in: expect.arrayContaining(['audio-v2:qs:123:flac', 'audio-v2:qs:123:320k']) } },
    }))
    expect(writeFile).toHaveBeenCalledWith(
      expect.stringContaining(tempPathPrefix),
      '[00:01.00]渠道歌词',
      'utf-8',
    )
    expect(rename).toHaveBeenCalledWith(
      expect.stringContaining(tempPathPrefix),
      lyricPath,
    )
  })

  it('切换音质时复用歌曲原有的歌词，酷狗按存储用的 FileHash 匹配', async () => {
    const lyric = '[00:01.00]本地歌词'
    const tlyric = '[00:01.00]本地翻译'
    findMany.mockImplementation(async ({ where }) => {
      expect(where.cacheKey.in).toContain('audio-v2:kg:file-hash:flac')
      expect(where.cacheKey.in).toContain('audio-v2:kg:file-hash:320k')
      expect(where.cacheKey.in).not.toContain('audio-v2:kg:123:flac')
      return [{ filePath: 'aa/new.mp3' }, { filePath: 'bb/original.flac' }]
    })
    readFile.mockImplementation(async (filePath: string) => {
      if (filePath.endsWith('original.tlyric.lrc')) return tlyric
      if (filePath.endsWith('original.lrc')) return lyric
      throw new Error('sidecar missing')
    })
    const musicInfo = { ...song, source: 'kg', hash: 'file-hash' }
    await cacheNativeLyricForMusic(musicInfo)
    expect(await fetchLyricForMusic(musicInfo)).toEqual({ lyric, tlyric })
    await settle()
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    expect(getLyric).toHaveBeenCalledOnce()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('新版记录缺少歌词时读取旧版磁盘歌词', async () => {
    const lyric = '[00:02.00]旧版歌词'
    findMany
      .mockResolvedValueOnce([{ filePath: 'aa/current.flac' }])
      .mockResolvedValueOnce([{ filePath: 'bb/previous.mp3' }])
    readFile.mockImplementation(async (filePath: string) => {
      if (filePath.endsWith('previous.lrc')) return lyric
      throw new Error('sidecar missing')
    })

    expect(await fetchLyricForMusic(song)).toEqual({ lyric, tlyric: null })
    expect(findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { cacheKey: { in: expect.arrayContaining(['audio-v2:qs:123:flac']) } },
    }))
    expect(findMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: { cacheKey: { in: ['qs:123:128k', 'qs:123:320k', 'qs:123:flac', 'qs:123:flac24bit'] } },
    }))
    await settle()
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    expect(getLyric).toHaveBeenCalledOnce()
  })

  it('合并同时发起的取词，短时间内跳过已确认缺词的歌曲', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    findMany.mockResolvedValue([])
    getLyric.mockResolvedValue(null)

    await Promise.all([cacheNativeLyricForMusic(song), cacheNativeLyricForMusic(song)])
    await cacheNativeLyricForMusic(song)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(1)
    expect(getLyric).toHaveBeenCalledTimes(1)

    vi.setSystemTime(Date.now() + 300_001)
    await cacheNativeLyricForMusic(song)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(2)
    expect(getLyric).toHaveBeenCalledTimes(2)
  })
})

describe('按来源优先级取词及后台升级', () => {
  const plain = { lyric: '[00:01]Hello', tlyric: '[00:01]你好' }
  const timed = { lyric: '[00:01.000]Hello', lxlyric: '[00:01.000]<0,300>Hello', tlyric: plain.tlyric }
  const request = () => fetchLyricForMusic(song)

  function disk(initial: Record<string, string>) {
    const files = new Map(Object.entries(initial).map(([suffix, value]) =>
      [path.resolve('/audio-cache', 'aa', 'song' + suffix), value]))
    findMany.mockResolvedValue([{ filePath: 'aa/song.flac' }])
    readFile.mockImplementation(async (key: string) => files.get(key) ?? '')
    copyFile.mockImplementation(async (from: string, to: string) => {
      if (!files.has(from)) throw Object.assign(new Error('missing'), { code: 'ENOENT' })
      files.set(to, files.get(from)!)
    })
    writeFile.mockImplementation(async (key: string, value: string) => files.set(key, value))
    rename.mockImplementation(async (from: string, to: string) => {
      files.set(to, files.get(from)!)
      files.delete(from)
    })
    unlink.mockImplementation(async (key: string) => files.delete(key))
    return files
  }

  const old = { '.lrc': plain.lyric, '.tlyric.lrc': plain.tlyric }
  const file = (suffix: string) => path.resolve('/audio-cache/aa/song' + suffix)

  it.each([plain, { ...plain, tlyric: null }, timed])('原生结果整份返回并缓存，不探测脚本 %j', async native => {
    disk({})
    fetchNativeLyric.mockResolvedValue(native)
    getLyric.mockResolvedValue({ ...timed, tlyric: plain.tlyric })
    expect(await request()).toEqual(native)
    expect(await request()).toEqual(native)
    await settle()
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    expect(getLyric).not.toHaveBeenCalled()
  })

  it('并发请求共享原生、脚本和标题搜索，搜索结果只进短期内存', async () => {
    const files = disk({})
    getLyric.mockResolvedValue(null)
    const search = vi.fn().mockResolvedValue(new Response(plain.lyric))
    vi.stubGlobal('fetch', search)
    const expected = { ...plain, tlyric: null }
    expect(await Promise.all([request(), request()])).toEqual([expected, expected])
    expect(files.size).toBe(0)
    expect(writeFile).not.toHaveBeenCalled()
    expect(await request()).toEqual(expected)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    expect(getLyric).toHaveBeenCalledOnce()
    expect(search).toHaveBeenCalledOnce()
  })

  it('搜索结果不会随音频落盘，满五分钟后优先重新获取原生普通歌词', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    findMany.mockResolvedValue([])
    getLyric.mockResolvedValue(null)
    const search = vi.fn().mockResolvedValue(new Response('同名错误版本'))
    vi.stubGlobal('fetch', search)
    const fallback = { lyric: '同名错误版本', tlyric: null }
    expect(await request()).toEqual(fallback)
    const files = disk({})
    await cacheNativeLyricForMusic(song)
    expect(files.size).toBe(0)
    expect(writeFile).not.toHaveBeenCalled()
    fetchNativeLyric.mockResolvedValue(plain)
    vi.setSystemTime(Date.now() + 299_999)
    expect(await request()).toEqual(fallback)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    vi.setSystemTime(Date.now() + 1)
    expect(await request()).toEqual(plain)
    await settle()
    expect(files.get(file('.lrc'))).toBe(plain.lyric)
    expect(files.get(file('.tlyric.lrc'))).toBe(plain.tlyric)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(2)
    expect(getLyric).toHaveBeenCalledOnce()
    expect(search).toHaveBeenCalledOnce()
  })

  it.each(['音频先完成', '歌词请求先发起'])('%s，同曲取词只发一次，多个音频通知只提交一次', async order => {
    const files = disk({})
    const source = Promise.withResolvers<typeof plain>()
    fetchNativeLyric.mockReturnValue(source.promise)
    const first = order === '音频先完成' ? cacheNativeLyricForMusic(song) : request()
    await settle()
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    const listeners = Promise.all([request(), request()])
    const callbacks = Promise.all([cacheNativeLyricForMusic(song), cacheNativeLyricForMusic(song)])
    expect(writeFile).not.toHaveBeenCalled()
    source.resolve(plain)
    expect(await listeners).toEqual([plain, plain])
    await Promise.all([first, callbacks])
    expect(files.get(file('.lrc'))).toBe(plain.lyric)
    expect(files.get(file('.tlyric.lrc'))).toBe(plain.tlyric)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    expect(rename).toHaveBeenCalledTimes(2)
    await cacheNativeLyricForMusic(song)
    expect(rename).toHaveBeenCalledTimes(2)
    expect(getLyric).not.toHaveBeenCalled()
  })

  it('慢写入不阻塞前台取词，同曲提交串行，另一首歌可先完成', async () => {
    const files = disk({})
    const other = { ...song, songmid: '456' }
    findMany.mockImplementation(async ({ where }) => [{
      filePath: where.cacheKey.in.some((key: string) => key.includes(':456:')) ? 'aa/other.mp3' : 'aa/song.flac',
    }])
    const move = rename.getMockImplementation()!
    const gate = Promise.withResolvers<void>()
    rename.mockImplementationOnce(async (from, to) => {
      await gate.promise
      return move(from, to)
    })
    fetchNativeLyric.mockResolvedValueOnce(plain).mockResolvedValueOnce(timed)
    expect(await request()).toEqual(plain)
    await settle()
    expect(rename).toHaveBeenCalledOnce()
    const waiting = cacheNativeLyricForMusic(song)
    expect(await request()).toEqual(plain)
    await cacheNativeLyricForMusic(other)
    expect(files.get(path.resolve('/audio-cache/aa/other.lxlyric.lrc'))).toBe(timed.lxlyric)
    expect(files.has(file('.lrc'))).toBe(false)
    gate.resolve()
    await waiting
    expect(files.get(file('.lrc'))).toBe(plain.lyric)
    expect(rename).toHaveBeenCalledTimes(5)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(2)
  })

  it('音频先落盘但首次取词失败，后续前台取词成功异步补写', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const files = disk({})
    vi.stubGlobal('fetch', vi.fn())
    getLyric.mockResolvedValue(null)
    await cacheNativeLyricForMusic(song)
    expect(fetch).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
    vi.setSystemTime(Date.now() + 300_000)
    fetchNativeLyric.mockResolvedValue(timed)
    expect(await request()).toEqual(timed)
    await settle()
    expect(files.get(file('.lxlyric.lrc'))).toBe(timed.lxlyric)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(2)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('数据库有记录但音频文件尚不存在时仅留内存，就绪通知后提交', async () => {
    const files = disk({})
    access.mockRejectedValue(new Error('not downloaded'))
    fetchNativeLyric.mockResolvedValue(plain)
    expect(await request()).toEqual(plain)
    await settle()
    expect(files.size).toBe(0)
    expect(writeFile).not.toHaveBeenCalled()
    access.mockResolvedValue(undefined)
    await cacheNativeLyricForMusic(song)
    expect(files.get(file('.lrc'))).toBe(plain.lyric)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
  })

  it('音频就绪不等待并发标题搜索，也不会把搜索结果写入边车', async () => {
    const files = disk({})
    const search = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', vi.fn(() => search.promise))
    const listener = request()
    await settle()
    await cacheNativeLyricForMusic(song)
    expect(fetch).toHaveBeenCalledOnce()
    search.resolve(new Response('模糊搜索'))
    expect(await listener).toEqual({ lyric: '模糊搜索', tlyric: null })
    expect(files.size).toBe(0)
    expect(writeFile).not.toHaveBeenCalled()
  })

  async function startMemoryUpgrade() {
    vi.useFakeTimers({ toFake: ['Date'] })
    findMany.mockResolvedValue([])
    let finish!: (value: typeof timed | typeof plain) => void
    let fail!: (error: Error) => void
    fetchNativeLyric.mockResolvedValueOnce(plain).mockImplementationOnce(() =>
      new Promise((resolve, reject) => { finish = resolve; fail = reject }))
    expect(await request()).toEqual(plain)
    await settle()
    vi.setSystemTime(Date.now() + 86_400_000)
    expect(await request()).toEqual(plain)
    const files = disk({})
    const saved = Promise.all([cacheNativeLyricForMusic(song), cacheNativeLyricForMusic(song)])
    expect(await request()).toEqual(plain)
    expect(writeFile).not.toHaveBeenCalled()
    return { files, finish, fail, saved }
  }

  it.each(['逐词', '普通', '异常'])('升级期间音频就绪，%s结果只落盘一次', async outcome => {
    const { files, finish, fail, saved } = await startMemoryUpgrade()
    if (outcome === '异常') {
      getLyric.mockRejectedValue(new Error('offline'))
      fail(new Error('timeout'))
    } else {
      finish(outcome === '逐词' ? timed : { ...plain, lyric: '不同版本' })
    }
    await saved
    const expected = outcome === '逐词' ? timed : plain
    expect(files.get(file('.lrc'))).toEqual(expected.lyric)
    expect(files.get(file('.tlyric.lrc'))).toBe(expected.tlyric ?? undefined)
    expect(files.get(file('.lxlyric.lrc'))).toBe(outcome === '逐词' ? timed.lxlyric : undefined)
    expect(rename).toHaveBeenCalledTimes(outcome === '逐词' ? 3 : 2)
    expect(await request()).toEqual(expected)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(2)
  })

  it.each([plain, timed])('升级期间落盘失败后保留有效内存结果并可重写 %j', async result => {
    const { files, finish, saved } = await startMemoryUpgrade()
    const write = writeFile.getMockImplementation()!
    writeFile.mockRejectedValue(new Error('disk full'))
    finish(result)
    await saved
    expect(writeFile).toHaveBeenCalledTimes(result === timed ? 3 : 2)
    expect(files.size).toBe(0)
    expect(await request()).toEqual(result)
    await settle()
    writeFile.mockImplementation(write)
    await cacheNativeLyricForMusic(song)
    expect(files.get(file('.lrc'))).toBe(result.lyric)
    expect(await request()).toEqual(result)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(2)
  })

  it.each(['首次获取', '逐词升级'])('%s查到空音频记录前收到就绪通知，排队复查并仅落盘一次', async mode => {
    vi.useFakeTimers({ toFake: ['Date'] })
    findMany.mockResolvedValue([])
    if (mode === '逐词升级') {
      fetchNativeLyric.mockResolvedValueOnce(plain)
      expect(await request()).toEqual(plain)
      await settle()
      vi.setSystemTime(Date.now() + 86_400_000)
    }
    let release!: () => void
    fetchNativeLyric.mockImplementationOnce(async () => {
      findMany.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve([]) }))
      return timed
    })
    expect(await request()).toEqual(mode === '首次获取' ? timed : plain)
    await settle()
    const files = disk({})
    const saved = cacheNativeLyricForMusic(song)
    await settle()
    expect(writeFile).not.toHaveBeenCalled()
    release()
    await saved
    expect(files.get(file('.lxlyric.lrc'))).toBe(timed.lxlyric)
    expect(rename).toHaveBeenCalledTimes(3)
    expect(await request()).toEqual(timed)
  })

  it('升级期间出现更新的磁盘逐词歌词时不回写旧快照', async () => {
    const { files, finish, saved } = await startMemoryUpgrade()
    files.set(file('.lrc'), timed.lyric)
    files.set(file('.lxlyric.lrc'), timed.lxlyric)
    files.set(file('.tlyric.lrc'), timed.tlyric)
    finish(plain)
    await saved
    expect(writeFile).not.toHaveBeenCalled()
    expect(await request()).toEqual(timed)
  })

  const updated = {
    lyric: '[00:01.000]Hello', tlyric: '[00:01.000]你好', lxlyric: '[00:01]<0,500>Hello',
  }

  it('升级中并发前台请求立即共享完整旧快照，不再访问磁盘，失败后释放快照', async () => {
    const files = disk(old)
    const source = Promise.withResolvers<typeof updated>()
    fetchNativeLyric.mockReturnValue(source.promise)
    expect(await request()).toEqual(plain)
    const reads = readFile.mock.calls.length
    const queries = findMany.mock.calls.length
    expect(await Promise.all([request(), request(), request()])).toEqual([plain, plain, plain])
    expect(readFile).toHaveBeenCalledTimes(reads)
    expect(findMany).toHaveBeenCalledTimes(queries)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    source.reject(new Error('offline'))
    await settle()
    expect(await request()).toEqual(plain)
    expect(readFile.mock.calls.length).toBeGreaterThan(reads)
    files.set(file('.tlyric.lrc'), '[00:01]您好')
    expect(await request()).toEqual({ ...plain, tlyric: '[00:01]您好' })
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
  })

  it('翻译已替换、原文尚未提交时只返回旧快照，音频就绪任务等待完整提交', async () => {
    const files = disk(old)
    const gate = Promise.withResolvers<void>()
    const move = rename.getMockImplementation()!
    rename.mockImplementationOnce(async (from, to) => {
      await move(from, to)
      await gate.promise
    })
    fetchNativeLyric.mockResolvedValue(updated)
    expect(await request()).toEqual(plain)
    await settle()
    expect(files.get(file('.lrc'))).toBe(plain.lyric)
    expect(files.get(file('.tlyric.lrc'))).toBe(updated.tlyric)
    const reads = readFile.mock.calls.length
    const done = vi.fn()
    const saved = cacheNativeLyricForMusic(song).then(done)
    expect(await Promise.all([request(), request()])).toEqual([plain, plain])
    expect(readFile).toHaveBeenCalledTimes(reads)
    expect(done).not.toHaveBeenCalled()
    gate.resolve()
    await saved
    expect(await request()).toEqual(updated)
    expect(rename).toHaveBeenCalledTimes(3)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
  })

  it('升级前已读取旧原文的请求跨越整个提交后丢弃混合结果', async () => {
    const files = disk(old)
    const source = Promise.withResolvers<typeof updated>()
    const gate = Promise.withResolvers<void>()
    fetchNativeLyric.mockReturnValue(source.promise)
    let originals = 0
    readFile.mockImplementation(async (key: string) => {
      if (key === file('.lrc')) originals++
      if (key === file('.tlyric.lrc') && originals === 2) await gate.promise
      return files.get(key) ?? ''
    })
    // 在首个取词 Promise 释放去重记录、调用方启动升级之间发起第二次读取。
    const listeners = [request()]
    while (!fetchNativeLyric.mock.calls.length && listeners.length < 50) {
      await Promise.resolve()
      listeners.push(request())
    }
    expect(await listeners[0]).toEqual(plain)
    await settle()
    expect(originals).toBe(2)
    source.resolve(updated)
    await settle()
    expect(files.get(file('.lrc'))).toBe(updated.lyric)
    expect(files.get(file('.tlyric.lrc'))).toBe(updated.tlyric)
    expect(files.get(file('.lxlyric.lrc'))).toBe(updated.lxlyric)
    gate.resolve()
    const results = await Promise.all(listeners)
    for (const result of results) expect([plain, updated]).toContainEqual(result)
    expect(results).toContainEqual(updated)
    expect(await request()).toEqual(updated)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
  })

  it('旧歌词立即返回，同曲只启动一次升级，成功后保留翻译并完整回读', async () => {
    const files = disk(old)
    let finish!: (value: typeof timed) => void
    fetchNativeLyric.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    expect(await Promise.all([request(), request()])).toEqual([plain, plain])
    expect(await request()).toEqual(plain)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    expect(writeFile).not.toHaveBeenCalled()
    finish(timed)
    await settle()
    expect(files).toEqual(new Map([[file('.lrc'), timed.lyric], [file('.lxlyric.lrc'), timed.lxlyric], [file('.tlyric.lrc'), timed.tlyric]]))
    expect(await request()).toEqual(timed)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    expect(getLyric).not.toHaveBeenCalled()
  })

  it.each([
    { ...timed, tlyric: null },
    { ...timed, lyric: '[00:01]Other', lxlyric: '[00:01]<0,300>Other' },
    { ...timed, lyric: '[00:02]Hello', lxlyric: '[00:02]<0,300>Hello' },
    timed,
  ])('残缺或错版逐词结果不覆盖磁盘缓存 %j', async candidate => {
    const initial = candidate === timed ? { ...old, '.lrc': plain.lyric + '\n[00:02]World' } : old
    const files = disk(initial)
    const before = new Map(files)
    fetchNativeLyric.mockResolvedValue(candidate)
    await request()
    await settle()
    expect(files).toEqual(before)
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('原生无结果后脚本可整份替换，包括翻译和逐词时间', async () => {
    disk(old)
    const result = { ...timed, tlyric: '[00:01.000]你好' }
    getLyric.mockResolvedValue(result)
    expect(await request()).toEqual(plain)
    await settle()
    expect(await request()).toEqual(result)
    expect(getLyric).toHaveBeenCalledOnce()
  })

  it('脚本仅返回普通歌词时不替换旧版本，也不按标题搜索', async () => {
    disk(old)
    vi.stubGlobal('fetch', vi.fn())
    getLyric.mockResolvedValue({ lyric: '[00:01]另一个版本', tlyric: null })
    expect(await request()).toEqual(plain)
    await settle()
    expect(await request()).toEqual(plain)
    expect(getLyric).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('内存普通歌词到期后异步重查脚本，不重用音源旧结果', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    findMany.mockResolvedValue([])
    getLyric.mockResolvedValueOnce(plain).mockResolvedValue(timed)
    expect(await request()).toEqual(plain)
    vi.setSystemTime(Date.now() + 86_399_999)
    expect(await request()).toEqual(plain)
    expect(getLyric).toHaveBeenCalledOnce()
    vi.setSystemTime(Date.now() + 1)
    expect(await request()).toEqual(plain)
    await settle()
    expect(await request()).toEqual(timed)
    expect(getLyric).toHaveBeenCalledTimes(2)
  })

  it('原生仅普通时保留旧缓存，24 小时后才重试，不继续探测脚本', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    disk(old)
    fetchNativeLyric.mockResolvedValueOnce({ lyric: '别的普通歌词' }).mockResolvedValue(timed)
    expect(await request()).toEqual(plain)
    await settle()
    expect(writeFile).not.toHaveBeenCalled()
    vi.setSystemTime(Date.now() + 86_399_999)
    expect(await request()).toEqual(plain)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    vi.setSystemTime(Date.now() + 1)
    expect(await request()).toEqual(plain)
    await settle()
    expect(await request()).toEqual(timed)
    expect(getLyric).not.toHaveBeenCalled()
  })

  it('无缓存首取逐词接口异常后普通接口成功，五分钟后再升级', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    disk({})
    fetchNativeLyric.mockImplementationOnce(async (_, status) => {
      status.failed = true
      return plain
    }).mockResolvedValue(timed)
    expect(await request()).toEqual(plain)
    await settle()
    vi.setSystemTime(Date.now() + 299_999)
    expect(await request()).toEqual(plain)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    vi.setSystemTime(Date.now() + 1)
    expect(await request()).toEqual(plain)
    await settle()
    expect(await request()).toEqual(timed)
  })

  it('升级异常不查标题，不写磁盘，五分钟后释放并重试', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    disk(old)
    vi.stubGlobal('fetch', vi.fn())
    fetchNativeLyric.mockRejectedValue(new Error('offline'))
    getLyric.mockRejectedValueOnce(new Error('timeout')).mockResolvedValue(timed)
    expect(await request()).toEqual(plain)
    await settle()
    expect(writeFile).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    vi.setSystemTime(Date.now() + 299_999)
    expect(await request()).toEqual(plain)
    expect(getLyric).toHaveBeenCalledOnce()
    vi.setSystemTime(Date.now() + 1)
    expect(await request()).toEqual(plain)
    await settle()
    expect(await request()).toEqual(timed)
    expect(getLyric).toHaveBeenCalledTimes(2)
  })

  it('提交原文失败时回滚整组文件并清理临时文件，五分钟后可重试', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const files = disk(old)
    const before = new Map(files)
    const move = rename.getMockImplementation()!
    rename.mockImplementation(async (from, to) => {
      if (to === file('.lrc')) throw new Error('rename failed')
      return move(from, to)
    })
    fetchNativeLyric.mockResolvedValue(timed)
    expect(await request()).toEqual(plain)
    await settle()
    expect(files).toEqual(before)
    expect(await request()).toEqual(plain)
    expect(fetchNativeLyric).toHaveBeenCalledOnce()
    rename.mockImplementation(move)
    vi.setSystemTime(Date.now() + 300_000)
    expect(await request()).toEqual(plain)
    await settle()
    expect(await request()).toEqual(timed)
    expect(fetchNativeLyric).toHaveBeenCalledTimes(2)
  })

  it('迟到的后台任务不能覆盖更新的逐词缓存', async () => {
    const files = disk(old)
    let finish!: (value: typeof timed) => void
    fetchNativeLyric.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    expect(await request()).toEqual(plain)
    files.set(file('.lxlyric.lrc'), '[00:01]<0,600>Hello')
    finish(timed)
    await settle()
    expect(writeFile).not.toHaveBeenCalled()
    expect(await request()).toEqual({ ...plain, lxlyric: '[00:01]<0,600>Hello' })
  })

  it('无音频时共享内存歌词，音频落盘时写入对应边车', async () => {
    findMany.mockResolvedValue([])
    getLyric.mockResolvedValue({ lxlyric: timed.lxlyric })
    const expected = { ...timed, tlyric: null }
    expect(await request()).toEqual(expected)
    expect(await request()).toEqual(expected)
    const files = disk({})
    await cacheNativeLyricForMusic(song)
    expect(files.get(file('.lxlyric.lrc'))).toBe(timed.lxlyric)
    expect(await request()).toEqual(expected)
    expect(getLyric).toHaveBeenCalledOnce()
  })
})

it('已有酷我混排缓存读取时拆分双语，避免对 LX 字时间再次解码', async () => {
  findMany.mockResolvedValue([{ filePath: 'aa/song.flac' }])
  const lx = '[kuwo:13]\n[00:01.000]<0,300>Hello\n[00:01.000]你好'
  readFile.mockImplementation(async (file: string) => {
    if (file.endsWith('song.lxlyric.lrc')) return lx
    if (file.endsWith('song.lrc')) return lx.replace('<0,300>', '')
    return ''
  })
  expect(await fetchLyricForMusic({ ...song, source: 'kw' })).toEqual({
    lyric: '[00:01.000]Hello', tlyric: '[00:01.000]你好', lxlyric: '[00:01.000]<0,300>Hello',
  })
  expect(fetchNativeLyric).not.toHaveBeenCalled()
})

it('多音质优先选择已有逐词缓存，不重复发起请求', async () => {
  findMany.mockResolvedValue([{ filePath: 'a.mp3' }, { filePath: 'b.flac' }])
  readFile.mockImplementation(async (file: string) => {
    if (file.endsWith('b.lxlyric.lrc')) return '[00:01]<0,300>Hello'
    if (file.endsWith('a.lrc') || file.endsWith('b.lrc')) return '[00:01]Hello'
    return ''
  })
  const result = await fetchLyricForMusic(song)
  expect(result?.lxlyric).toEqual('[00:01]<0,300>Hello')
  expect(fetchNativeLyric).not.toHaveBeenCalled()
  expect(getLyric).not.toHaveBeenCalled()
})
