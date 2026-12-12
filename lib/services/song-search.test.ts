import { expect, it, vi } from 'vitest'
import { getPluginBinding, getPluginPage } from './platform-catalog'
import { resolveSongSearch, searchCandidates } from './song-search'

vi.mock('./platform-catalog', () => ({ getPluginBinding: vi.fn(), getPluginPage: vi.fn() }))
vi.mock('@/lib/adapters/search', () => ({
  getSearchPageSize: (_source: string, size: number) => Math.min(size, 20),
  search: vi.fn(async () => ({ list: [] })),
}))

it('固定插件版本，续页失败仍返回已取结果但不作为完整页缓存', async () => {
  vi.mocked(getPluginPage).mockResolvedValueOnce({
    items: [{ name: 'test', source: 'demo', songmid: '42', singer: '', interval: '', types: [], _types: {}, typeUrl: {} }],
    revision: 'v1', continuation: 'next', hasMore: true,
  }).mockRejectedValueOnce(new Error('timeout'))
  const result = await searchCandidates('demo', 'test', 5, 'v1')
  expect(result).toMatchObject({ list: [{ songmid: '42' }], incomplete: true })
  expect(getPluginBinding).not.toHaveBeenCalled()
  expect(getPluginPage).toHaveBeenLastCalledWith('demo', 'searchSongs', { keyword: 'test', limit: 20 }, 2, 'v1', 'next')
})

it('未绑定时只允许明确支持的内置平台', async () => {
  expect(await resolveSongSearch('wy', 60, null)).toMatchObject({ kind: 'builtin', limit: 20 })
  await expect(resolveSongSearch('constructor', 30, null)).rejects.toThrow('未启用')
  vi.mocked(getPluginBinding).mockResolvedValue('rev')
  expect(await resolveSongSearch('demo', 60)).toMatchObject({ kind: 'plugin', limit: 30 })
})
