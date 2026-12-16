import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { resolveMusicInfoById, getFirstMusicInfoByArtistAndTitle, fetchLyricForMusic } = vi.hoisted(() => ({
  resolveMusicInfoById: vi.fn(),
  getFirstMusicInfoByArtistAndTitle: vi.fn(),
  fetchLyricForMusic: vi.fn(),
}))

vi.mock('./db', () => ({
  resolveMusicInfoById,
  getFirstMusicInfoByArtistAndTitle,
}))

vi.mock('./services/lyrics', () => ({ fetchLyricForMusic }))

vi.mock('./logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock('./music-core/dist/music-pic', () => ({ getPic: vi.fn() }))

const { handleGetLyricsAsync, handleGetLyricsBySongIdAsync } = await import('./subsonic-metadata')

const musicInfo = {
  source: 'kw',
  songmid: '123',
  name: '测试歌曲',
  singer: '测试歌手',
  albumName: '测试专辑',
  interval: '03:00',
  types: [],
  _types: {},
  typeUrl: {},
}

describe('Subsonic lyrics', () => {
  it('getLyrics 使用标准 lyrics.value，并通过统一歌词服务获取缓存内容', async () => {
    resolveMusicInfoById.mockResolvedValueOnce(musicInfo)
    fetchLyricForMusic.mockResolvedValueOnce({ lyric: '[00:01.00]第一句', tlyric: null })

    const response = await handleGetLyricsAsync(
      new NextRequest('http://localhost/rest/getLyrics.view?id=kw-123'),
      {} as never,
    )
    const xml = await response.text()

    expect(fetchLyricForMusic).toHaveBeenCalledWith(musicInfo)
    expect(xml).toContain('<lyrics artist="测试歌手" title="测试歌曲" value="[00:01.00]第一句"/>')
    expect(xml).not.toContain('<line')
  })

  it('传统 artist 与 title 参数可定位歌曲', async () => {
    getFirstMusicInfoByArtistAndTitle.mockResolvedValueOnce(musicInfo)
    fetchLyricForMusic.mockResolvedValueOnce({ lyric: '歌词正文', tlyric: null })

    const response = await handleGetLyricsAsync(
      new NextRequest('http://localhost/rest/getLyrics.view?f=json&artist=%E6%B5%8B%E8%AF%95%E6%AD%8C%E6%89%8B&title=%E6%B5%8B%E8%AF%95%E6%AD%8C%E6%9B%B2'),
      {} as never,
    )
    const body = await response.json() as { 'subsonic-response': { lyrics: { value: string } } }

    expect(getFirstMusicInfoByArtistAndTitle).toHaveBeenCalledWith('测试歌手', '测试歌曲')
    expect(response.headers.get('content-type')).toContain('application/json')
    expect(body['subsonic-response'].lyrics.value).toBe('歌词正文')
  })

  it('getLyricsBySongId 同样复用统一歌词服务', async () => {
    resolveMusicInfoById.mockResolvedValueOnce(musicInfo)
    fetchLyricForMusic.mockResolvedValueOnce({ lyric: '[00:01.00]第一句', tlyric: null })

    const response = await handleGetLyricsBySongIdAsync(
      new NextRequest('http://localhost/rest/getLyricsBySongId.view?f=json&id=kw-123'),
      {} as never,
    )
    const body = await response.json() as { 'subsonic-response': { lyricsList: { structuredLyrics: unknown[] } } }

    expect(fetchLyricForMusic).toHaveBeenCalledWith(musicInfo)
    expect(body['subsonic-response'].lyricsList.structuredLyrics).toHaveLength(1)
  })
})

describe('OpenSubsonic songLyrics v2', () => {
  const lyrics = {
    lyric: '[offset:-100]\n[00:01]前奏\n[00:02]你 &🎵\n[00:04]尾声',
    lxlyric: '[offset:-100]\n[00:02]<100,200>你 <300,400>&<700,300>🎵\n[00:04]<0,100>不匹配',
    tlyric: '[00:02]Translation',
  }

  async function request(params: string, data: { lyric: string; lxlyric?: string; tlyric?: string } = lyrics) {
    resolveMusicInfoById.mockResolvedValueOnce(musicInfo)
    fetchLyricForMusic.mockResolvedValueOnce(data)
    return handleGetLyricsBySongIdAsync(
      new NextRequest(`http://localhost/rest/getLyricsBySongId.view?id=kw-123&${params}`), {} as never,
    )
  }

  it('保留行号、毫秒时间和 UTF-8 字节位置，偏移不重复应用，翻译单独返回', async () => {
    const response = await request('enhanced=true&f=json')
    expect(fetchLyricForMusic).toHaveBeenLastCalledWith(musicInfo)
    const [main, trans] = (await response.json())['subsonic-response'].lyricsList.structuredLyrics
    expect(main.kind).toBe('main')
    expect(main.offset).toBe(-100)
    expect(main.line).toHaveLength(3)
    expect(main.cueLine).toEqual([{
      index: 1, start: 2100, end: 3000, value: '你 &🎵',
      cue: [
        { start: 2100, end: 2300, byteStart: 0, byteEnd: 3, value: '你 ' },
        { start: 2300, end: 2700, byteStart: 4, byteEnd: 4, value: '&' },
        { start: 2700, end: 3000, byteStart: 5, byteEnd: 8, value: '🎵' },
      ],
    }])
    expect(trans).toMatchObject({ kind: 'translation', line: [{ start: 2000, value: 'Translation' }] })
  })

  it('XML 中 cueLine 使用 value 属性，cue 使用转义后的元素正文', async () => {
    const xml = await (await request('enhanced=true')).text()
    expect(xml).toContain('<cueLine index="1" start="2100" end="3000" value="你 &amp;🎵">')
    expect(xml).toContain('<cue start="2300" end="2700" byteStart="4" byteEnd="4">&amp;</cue>')
  })

  it.each(['', '&enhanced=false'])('旧客户端收到普通原文和翻译轨 %s', async query => {
    const response = await request('f=json' + query)
    const tracks = (await response.json())['subsonic-response'].lyricsList.structuredLyrics
    expect(tracks).toHaveLength(2)
    expect(tracks[0].lang).toBe('zh')
    expect(tracks[1]).toMatchObject({ lang: 'en', synced: true, line: [{ start: 2000, value: 'Translation' }] })
    expect(tracks[1]).not.toHaveProperty('kind')
    expect(tracks[1]).not.toHaveProperty('cueLine')
    expect(tracks[0].line[1]).toEqual({ start: 2000, value: '你 &🎵' })
    expect(tracks[0]).not.toHaveProperty('cueLine')
    expect(tracks[0]).not.toHaveProperty('kind')
  })

  it('增强请求没有字时间时保留普通原文和翻译', async () => {
    const response = await request('f=json&enhanced=true', { lyric: '[00:01]Hello', tlyric: '[00:01]你好' })
    const tracks = (await response.json())['subsonic-response'].lyricsList.structuredLyrics
    expect(tracks).toMatchObject([
      { kind: 'main', line: [{ start: 1000, value: 'Hello' }] },
      { kind: 'translation', line: [{ start: 1000, value: '你好' }] },
    ])
    expect(tracks[0]).not.toHaveProperty('cueLine')
  })

  it.each([false, true])('仅完整匹配时输出逐词轨 offset，完整匹配=%s', async full => {
    const response = await request('f=json&enhanced=true', {
      lyric: '[00:01]A\n[00:03]B',
      lxlyric: '[offset:-500]\n[00:01]<0,300>A' + (full ? '\n[00:03]<0,300>B' : ''),
    })
    const [main] = (await response.json())['subsonic-response'].lyricsList.structuredLyrics
    expect(main.offset).toBe(full ? -500 : undefined)
    expect(main.line[1]).toEqual({ start: 3000, value: 'B' })
  })

  it('同时间戳按原文定位，保留重复时间的独立字轨', async () => {
    const response = await request('f=json&enhanced=true', {
      lyric: '[00:01]Hello\n[00:01]和声',
      lxlyric: '[00:01]<0,300>Hello\n[00:01]<50,500>和声\n[00:01]你好',
    })
    const [main] = (await response.json())['subsonic-response'].lyricsList.structuredLyrics
    expect(main.cueLine).toMatchObject([
      { index: 0, start: 1000, end: 1300, value: 'Hello' },
      { index: 1, start: 1050, end: 1550, value: '和声' },
    ])
  })

  it.each([['[00:03]普通歌词', true], ['纯文本', false]] as const)('没有逐词数据时保留 %s', async (lyric, synced) => {
    const response = await request('f=json&enhanced=true', { lyric })
    const [main] = (await response.json())['subsonic-response'].lyricsList.structuredLyrics
    expect(main.synced).toBe(synced)
    expect(main.line).toHaveLength(1)
    expect(main).not.toHaveProperty('cueLine')
  })
})
