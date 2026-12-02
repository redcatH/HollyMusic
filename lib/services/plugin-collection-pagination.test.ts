import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MusicInfo } from '@/lib/types/music'

const { getPluginPage, persistPluginSongs } = vi.hoisted(() => ({ getPluginPage: vi.fn(), persistPluginSongs: vi.fn() }))
vi.mock('./platform-catalog', () => ({ getPluginPage, persistPluginSongs }))
vi.mock('@/lib/cache-manager', () => ({ searchCache: { get: vi.fn(() => null), set: vi.fn() } }))
vi.mock('@/lib/db', () => ({ getStorageSongmidForMusicInfo: (song: MusicInfo) => song.songmid, upsertMusicInfosInTransaction: vi.fn() }))
vi.mock('@/lib/logger', () => ({ logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
const { getRecommendedPlaylistDetail } = await import('./discovery-service')

const songs = (ids: number[]): MusicInfo[] => ids.map(id => ({ songmid: String(id), name: `歌曲${id}`, singer: '歌手' } as MusicInfo))
const page = (items: MusicInfo[], paging: { hasMore: boolean; nextCursor?: string }, total?: number) => ({
  items, ...paging, total, revision: 'rev-1', collection: { name: '平台歌单', description: '', cover: '', author: '' },
})

describe('平台插件集合翻页', () => {
  beforeEach(() => {
    getPluginPage.mockReset()
    persistPluginSongs.mockImplementation(async (items: MusicInfo[]) => items)
  })

  it('首页已达到声明总数时不再续页，即使插件仍报告 hasMore', async () => {
    getPluginPage.mockResolvedValue({ ...page(songs([1, 2, 3]), { hasMore: true, nextCursor: '46' }, 3), continuation: 'rev-1.tok.46' })
    const detail = await getRecommendedPlaylistDetail('qs', 'qs-playlist')
    expect(getPluginPage).toHaveBeenCalledTimes(1)
    expect(getPluginPage).toHaveBeenNthCalledWith(1, 'qs', 'getPlaylist', { id: 'qs-playlist', limit: 50 })
    expect(detail?.tracks.map(song => song.songmid)).toEqual(['1', '2', '3'])
  })

  it('多页歌单累计达到声明总数后停止，不再请求插件会报错的末页', async () => {
    getPluginPage
      .mockResolvedValueOnce({ ...page(songs([1, 2, 3]), { hasMore: true, nextCursor: 'a' }, 5), continuation: 'rev-1.tok.a' })
      .mockResolvedValueOnce({ ...page(songs([4, 5]), { hasMore: true, nextCursor: 'b' }, 5), continuation: 'rev-1.tok.b' })
    const detail = await getRecommendedPlaylistDetail('qs', 'qs-playlist')
    expect(getPluginPage).toHaveBeenCalledTimes(2)
    expect(getPluginPage).toHaveBeenNthCalledWith(2, 'qs', 'getPlaylist', { id: 'qs-playlist', limit: 50 }, 2, 'rev-1', 'rev-1.tok.a')
    expect(detail?.tracks.map(song => song.songmid)).toEqual(['1', '2', '3', '4', '5'])
  })

  it('未声明总数的插件仍按续页读取到结束', async () => {
    getPluginPage
      .mockResolvedValueOnce({ ...page(songs([1, 2]), { hasMore: true, nextCursor: 'a' }), continuation: 'rev-1.tok.a' })
      .mockResolvedValueOnce({ ...page(songs([3]), { hasMore: false }) })
    const detail = await getRecommendedPlaylistDetail('qs', 'qs-playlist')
    expect(getPluginPage).toHaveBeenCalledTimes(2)
    expect(detail?.tracks.map(song => song.songmid)).toEqual(['1', '2', '3'])
  })
})
