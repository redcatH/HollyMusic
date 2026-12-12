import { NextRequest } from 'next/server'
import { bench, vi } from 'vitest'
import type { SearchResultData } from '@/lib/contracts'
import { GET } from './route'

// 固定 30 首的缓存命中场景，只测路由、搜索服务和 JSON 往返。
vi.mock('@/lib/services/user-context', () => ({ requireUser: async () => ({ id: 1, username: 'listener' }) }))
vi.mock('@/lib/services/platform-catalog', () => ({ getPluginBinding: async () => null }))
vi.mock('@/lib/adapters/search', () => ({ getSearchPageSize: () => 30 }))
vi.mock('@/lib/db', () => ({}))
vi.mock('@/lib/cache-manager', () => ({ searchCache: { get: () => page } }))

const page: SearchResultData = {
  source: 'kw', limit: 30, page: 1, total: 60, allPage: 2, hasMore: true, nextPage: 2,
  list: Array.from({ length: 30 }, (_, index) => ({
    uid: 'kw-' + index, songmid: String(index), source: 'kw', name: '测试曲目' + index,
    singer: '歌手', interval: '03:20', types: [{ type: '320k', size: '8 MB' }], _types: {}, typeUrl: {},
  })),
}

bench('GET /api/search (30 cached songs)', async () => {
  const res = await GET(new NextRequest('https://music.test/api/search?source=kw&keyword=test'))
  if (!res.ok || (await res.json()).data.list.length !== 30) throw new Error('搜索基准响应异常')
})
