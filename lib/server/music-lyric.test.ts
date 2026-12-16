import { afterEach, describe, expect, it, vi } from 'vitest'
import { encryptQrc } from 'qrc-decoder'
import { deflateSync } from 'zlib'
import { fetchNativeLyric, parseKuwoLyricsPayload, parseKuwoLrcx, parseTimedLyrics } from './music-lyric'
import type { MusicInfo } from '@/lib/types/music'

const baseMusicInfo: Omit<MusicInfo, 'source' | 'songmid'> = {
  name: '测试歌曲',
  singer: '测试歌手',
  interval: '03:00',
  types: [],
  _types: {},
  typeUrl: {},
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('parseKuwoLyricsPayload', () => {
  it('将酷我按歌曲 ID 返回的歌词转换为带毫秒时间轴的 LRC', () => {
    expect(parseKuwoLyricsPayload({
      data: {
        lrclist: [
          { time: '0.0', lineLyric: '歌曲信息' },
          { time: '12.628', lineLyric: '第一句歌词' },
        ],
      },
    })).toBe('[00:00.000]歌曲信息\n[00:12.628]第一句歌词')
  })

  it('在响应无有效歌词行时返回 null', () => {
    expect(parseKuwoLyricsPayload({ data: { lrclist: [] } })).toBeNull()
  })
})

describe('fetchNativeLyric', () => {
  it('QQ 数字 ID 请求 QRC，分别解析加密正文与翻译', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({
      code: 0, req: { code: 0, data: {
        songID: 123,
        lyric: encryptQrc('<Lyric_1 LyricContent="[1200,800]你(1200,300)好(1500,500)"/>'),
        trans: encryptQrc('[1200,800]Hello'),
      } },
    }))
    vi.stubGlobal('fetch', fetch)
    await expect(fetchNativeLyric({ ...baseMusicInfo, source: 'tx', songmid: '001test', songId: '123' }))
      .resolves.toEqual({
        lyric: '[00:01.200]你好',
        lxlyric: '[00:01.200]<0,300>你<300,500>好',
        tlyric: '[00:01.200]Hello',
      })
    expect(JSON.parse(fetch.mock.calls[0][1].body).req.param.songID).toBe(123)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('QQ 逐字数据损坏时仍按原 songmid 获取普通歌词', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ code: 0, req: { code: 0, data: { songID: 123, lyric: '0123456789abcdef' } } }))
      .mockResolvedValueOnce(Response.json({ code: 0, lyric: Buffer.from('[00:02]原词').toString('base64') }))
    vi.stubGlobal('fetch', fetch)
    const status = { failed: false }
    await expect(fetchNativeLyric({ ...baseMusicInfo, source: 'tx', songmid: '001test', songId: 123 }, status))
      .resolves.toEqual({ lyric: '[00:02]原词', tlyric: null })
    expect(status.failed).toBe(true)
    expect(fetch.mock.calls[1][0]).toContain('songmid=001test')
  })

  it('解析 QQ 音乐 Base64 的原文与翻译，并保持 LRC 时间轴', async () => {
    const lyric = '[00:01.000]原文'
    const translation = '[00:01.000]翻译'
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 0,
      lyric: Buffer.from(lyric).toString('base64'),
      trans: Buffer.from(translation).toString('base64'),
    })))
    vi.stubGlobal('fetch', fetch)

    await expect(fetchNativeLyric({ ...baseMusicInfo, source: 'tx', songmid: '001test' })).resolves.toEqual({
      lyric,
      tlyric: translation,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('使用咪咕歌曲随搜索结果保存的 lrcUrl，不按歌名重新搜索', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('[00:02.000]精确歌词'))
    vi.stubGlobal('fetch', fetch)

    await expect(fetchNativeLyric({
      ...baseMusicInfo,
      source: 'mg',
      songmid: '123',
      lrcUrl: 'https://lyrics.example.test/exact.lrc',
    })).resolves.toEqual({ lyric: '[00:02.000]精确歌词', tlyric: null })
    expect(fetch.mock.calls[0][0]).toBe('https://lyrics.example.test/exact.lrc')
  })

  it('酷我 LRCX 还原字时间并保留普通 LRC', async () => {
    const plainLyric = '[00:01.000]<300,-300>native lyric'
    const key = Buffer.from('yeelion')
    const encrypted = Buffer.from(plainLyric)
    for (let index = 0; index < encrypted.length; index++) encrypted[index] ^= key[index % key.length]
    const raw = Buffer.concat([
      Buffer.from('tp=content\r\n\r\n'),
      deflateSync(Buffer.from(encrypted.toString('base64'))),
    ])
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(raw))
    vi.stubGlobal('fetch', fetch)

    await expect(fetchNativeLyric({ ...baseMusicInfo, source: 'kw', songmid: '306518865' })).resolves.toEqual({
      lyric: '[00:01.000]native lyric',
      lxlyric: '[00:01.000]<0,300>native lyric',
      tlyric: null,
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(fetch.mock.calls[0][0])).toContain('newlyric.kuwo.cn/newlyric.lrc?')
  })

  it('酷狗候选不匹配歌曲与歌手时不下载第一条搜索结果', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ id: 'wrong', accesskey: 'wrong', song: '另一首歌', singer: '另一位歌手' }],
    })))
    vi.stubGlobal('fetch', fetch)

    await expect(fetchNativeLyric({
      ...baseMusicInfo,
      source: 'kg',
      songmid: '123',
      hash: 'song-hash',
    })).resolves.toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

it.each([
  ['yrc', '(1100,300,0)你(1400,400,0)好'],
  ['mrc', '你(1100,300)好(1400,400)'],
  ['krc', '<100,300,0>你<400,400,0>好'],
] as const)('统一 %s 字时间并去除普通歌词中的标记', (format, text) => {
  expect(parseTimedLyrics(`[1000,800]${text}`, format)).toEqual({
    lyric: '[00:01.000]你好',
    tlyric: null,
    lxlyric: '[00:01.000]<100,300>你<400,400>好',
  })
})

it('网易云逐字接口失败后仍能获取普通歌词', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ lrc: { lyric: '[00:01]原文' } })))
  await expect(fetchNativeLyric({ ...baseMusicInfo, source: 'wy', songmid: '123' }))
    .resolves.toEqual({ lyric: '[00:01]原文', tlyric: null })
})

it('酷我同时间戳的普通译文不覆盖逐词原文', () => {
  expect(parseKuwoLrcx('[00:01.000]<0,300>Hello\n[00:01.000]你好')).toEqual({
    lyric: '[00:01.000]Hello', tlyric: '[00:01.000]你好', lxlyric: '[00:01.000]<0,300>Hello',
  })
})

it('酷我借用下一句时间的译文回到上一句，并按酷我系数解码原文', () => {
  expect(parseKuwoLrcx('[kuwo:13]\n[offset:-100]\n[00:01]<300,-300>Hello\n[00:02.00]你好\n[00:02.000]<400,-400>World')).toEqual({
    lyric: '[offset:-100]\n[00:01.000]Hello\n[00:02.000]World',
    tlyric: '[offset:-100]\n[00:01.000]你好',
    lxlyric: '[offset:-100]\n[00:01.000]<0,300>Hello\n[00:02.000]<0,400>World',
  })
})

it('原生逐词接口临时失败后仍返回普通歌词，并标记本次探测失败', async () => {
  const probe = { failed: false }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ lrc: { lyric: '[00:01]A' } })))
  const result = await fetchNativeLyric({ ...baseMusicInfo, source: 'wy', songmid: '123' }, probe)
  expect(result?.lyric).toBe('[00:01]A')
  expect(probe.failed).toBe(true)
})
it('网易云部分 YRC 仅补充匹配行，保留完整 LRC 和译文', async () => {
  const lyric = '[00:01]A\n[00:02]B'
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    lrc: { lyric }, yrc: { lyric: '[1000,500](1000,500,0)A' }, tlyric: { lyric: '[00:01]甲\n[00:02]乙' },
  })))
  await expect(fetchNativeLyric({ ...baseMusicInfo, source: 'wy', songmid: '123' })).resolves.toEqual({
    lyric, lxlyric: '[00:01.000]<0,500>A', tlyric: '[00:01]甲\n[00:02]乙',
  })
  expect(fetch).toHaveBeenCalledOnce()
})

it('上一句已有译文时，前置译文保留本句时间', () => {
  expect(parseKuwoLrcx('[00:01]<0,500>A\n[00:01]甲\n[00:02]乙\n[00:02]<0,500>B')?.tlyric)
    .toBe('[00:01.000]甲\n[00:02.000]乙')
})

it('原生逐词与普通歌词共用全局偏移', () => {
  expect(parseTimedLyrics('[offset:-300]\n[1000,500]<0,500,0>A', 'krc')).toEqual({
    lyric: '[offset:-300]\n[00:01.000]A', lxlyric: '[offset:-300]\n[00:01.000]<0,500>A', tlyric: null,
  })
})
