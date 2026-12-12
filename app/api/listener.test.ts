import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { starSong } from '@/lib/api/favorites'
import { reportPlay } from '@/lib/api/history'
import { getLyrics } from '@/lib/api/lyrics'
import { buildAudioUrl, getTrackByUid } from '@/lib/api/music'
import { getPlatformCatalog } from '@/lib/api/platforms'
import { listPlaylists } from '@/lib/api/playlists'
import { search } from '@/lib/api/search'
import { PLAYBACK_ERROR_HEADER, PLAYBACK_REQUEST_ID_HEADER } from '@/lib/playback-protocol'
import { PluginError } from '@/lib/server/platform-plugin-contract'
import { AuthError } from '@/lib/services/user-context'
import type { Song } from '@/lib/types/music'
import * as audio from './audio/route'
import * as favorites from './favorites/route'
import * as history from './history/route'
import * as lyrics from './lyrics/route'
import * as catalog from './platforms/catalog/route'
import * as playlists from './playlists/route'
import * as searchRoute from './search/route'
import * as track from './track/route'

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(), search: vi.fn(), lookup: vi.fn(), serve: vi.fn(),
  star: vi.fn(), report: vi.fn(), playlists: vi.fn(), catalog: vi.fn(),
}))
vi.mock('@/lib/services/user-context', () => ({ requireUser: mocks.requireUser, AuthError: class extends Error {} }))
vi.mock('@/lib/services/search-service', () => ({ searchSongs: mocks.search, SearchStorageError: class extends Error {} }))
vi.mock('@/lib/services/platform-catalog', () => ({ getPluginPage: mocks.catalog }))
vi.mock('@/lib/db', () => ({ resolveMusicInfoById: mocks.lookup }))
vi.mock('@/lib/server/platform-audio-details', () => ({ enrichAudioDetails: vi.fn() }))
vi.mock('@/lib/server/music-audio', () => ({ serveMusicAudio: mocks.serve }))
vi.mock('@/lib/services/lyrics', () => ({ fetchLyricForMusic: async () => null }))
vi.mock('@/lib/services/favorites-service', () => ({ starSong: mocks.star }))
vi.mock('@/lib/services/history-service', () => ({ reportPlay: mocks.report }))
vi.mock('@/lib/services/playlist-service', () => ({ listPlaylistsForUser: mocks.playlists }))

const song: Song = {
  uid: 'kg-stored-42', songmid: 'raw', songId: 7, name: '测试', singer: '歌手',
  source: 'kg', interval: '03:20', types: [], _types: {}, typeUrl: {},
}

// 让实际客户端与 Next 路由互测，不启动服务器，也不调用外部音源。
const handlers: Record<string, (request: NextRequest) => Promise<Response>> = {
  'GET /api/search': searchRoute.GET,
  'GET /api/platforms/catalog': catalog.GET,
  'GET /api/track': track.GET,
  'GET /api/lyrics': lyrics.GET,
  'GET /api/audio': audio.GET,
  'HEAD /api/audio': audio.HEAD,
  'GET /api/playlists': playlists.GET,
  'POST /api/favorites': favorites.POST,
  'POST /api/history': history.POST,
}

describe('普通听众 HTTP 兼容性', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.requireUser.mockResolvedValue({ id: 23, username: 'listener' })
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const request = new NextRequest(new URL(url, 'https://music.test'), init)
      return handlers[request.method + ' ' + request.nextUrl.pathname](request)
    })
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('搜索续页、反查、歌词、收藏和历史使用服务端 UID 和当前账号', async () => {
    mocks.search.mockResolvedValue({
      list: [song], page: 2, total: 1, totalKnown: false, allPage: 2, source: 'kg',
      hasMore: true, limit: 20, nextPage: 3, nextCursor: 'next',
    })
    mocks.lookup.mockResolvedValue(song)
    mocks.star.mockResolvedValue({ starred: true })
    mocks.playlists.mockResolvedValue([])
    const page = await search('kg', '歌 & 曲', 2, 20, undefined, 'a+b/c=')
    expect(mocks.search).toHaveBeenCalledWith('kg', '歌 & 曲', 2, 20, 'a+b/c=')
    expect(page).toMatchObject({ totalKnown: false, nextCursor: 'next', nextPage: 3 })
    const { uid } = page.list[0]
    const track = await getTrackByUid(uid)
    expect(track.uid).toBe(song.uid)
    expect(await getLyrics(uid)).toEqual({ songId: uid, lyric: null, tlyric: null, hasLyric: false })
    expect(mocks.lookup.mock.calls).toEqual([[song.uid], [song.uid]])
    expect(await starSong(uid)).toEqual({ starred: true })
    expect(mocks.star).toHaveBeenCalledWith(23, song.uid)
    expect(await reportPlay(track.musicInfo)).toEqual({ reported: true })
    expect(mocks.report).toHaveBeenCalledWith('listener', song)
    expect(await listPlaylists()).toEqual({ list: [] })
    expect(mocks.playlists).toHaveBeenCalledWith('listener')
  })

  it('目录续页使用宿主游标，插件版本切换后保留 409', async () => {
    mocks.catalog.mockResolvedValueOnce({ items: [], hasMore: true, continuation: 'v1.next' })
      .mockRejectedValueOnce(new PluginError('请重新加载', 409))
    const page = await getPlatformCatalog('demo', 'listPlaylists', { limit: 10 })
    expect(page).toEqual({ items: [], hasMore: true, nextCursor: 'v1.next' })
    const res = await fetch('/api/platforms/catalog?source=demo&capability=listPlaylists&page=2&limit=10&cursor=' + page.nextCursor)
    expect(mocks.catalog).toHaveBeenLastCalledWith('demo', 'listPlaylists', { limit: 10 }, 2, undefined, 'v1.next', false)
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ success: false, error: { code: 'PLATFORM_CATALOG_ERROR' } })
  })

  it('预检不带正文，拖动进度保留 Range、实际状态与音质选项', async () => {
    mocks.lookup.mockResolvedValue(song)
    mocks.serve.mockResolvedValueOnce(new Response(null))
      .mockResolvedValueOnce(new Response('ab', { status: 206, headers: { 'Content-Range': 'bytes 4-5/10' } }))
    const url = buildAudioUrl(song.uid, 'flac', { exact: true, surround: true })
    expect((await fetch(url, { method: 'HEAD' })).body).toBeNull()
    const res = await fetch(url, { headers: { Range: 'bytes=4-5' } })
    expect(res.status).toBe(206)
    expect(res.headers.get('Content-Range')).toBe('bytes 4-5/10')
    expect(await res.text()).toBe('ab')
    const options = { musicInfo: song, quality: 'flac', exact: true, surround: true }
    expect(mocks.serve.mock.calls).toMatchObject([
      [{ ...options, isHead: true, rangeHeader: null }],
      [{ ...options, isHead: false, rangeHeader: 'bytes=4-5' }],
    ])
    expect(mocks.lookup.mock.calls).toEqual([[song.uid], [song.uid]])
  })

  it('缺失音频的 HEAD 仍能通过响应头诊断', async () => {
    mocks.lookup.mockResolvedValue(null)
    const res = await fetch(buildAudioUrl(song.uid), { method: 'HEAD' })
    expect(res.status).toBe(404)
    expect(res.body).toBeNull()
    expect(res.headers.get(PLAYBACK_ERROR_HEADER)).toBe('NOT_FOUND')
    expect(res.headers.get(PLAYBACK_REQUEST_ID_HEADER)).toBeTruthy()
    expect(mocks.serve).not.toHaveBeenCalled()
  })

  it.each(['GET /api/search', 'GET /api/platforms/catalog', 'GET /api/track', 'GET /api/lyrics',
    'GET /api/playlists', 'POST /api/favorites', 'POST /api/history'])('%s 会话失效优先返回 401', async key => {
    mocks.requireUser.mockRejectedValue(new AuthError('未登录'))
    const [method, path] = key.split(' ')
    const res = await fetch(path, { method })
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } })
  })
})
