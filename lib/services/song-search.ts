import { search, getSearchPageSize } from '@/lib/adapters/search'
import type { MusicInfo, SearchResult } from '@/lib/contracts'
import { BUILTIN_PLATFORM_IDS } from '@/lib/platform-plugins'
import { PluginError } from '@/lib/server/platform-plugin-contract'
import { getPluginBinding, getPluginPage } from './platform-catalog'

export interface SongPage extends SearchResult {
  nextCursor?: string
  totalKnown?: boolean
}

interface SongSearch {
  kind: 'builtin' | 'plugin'
  limit: number
  read: (keyword: string, page: number, cursor?: string) => Promise<SongPage>
}

/** undefined 查当前绑定，null 明确使用内置实现，字符串固定到本次聚合开始时的插件版本。 */
export async function resolveSongSearch(source: string, requestedLimit: number, revision?: string | null): Promise<SongSearch> {
  const binding = revision === undefined ? await getPluginBinding(source, 'searchSongs') : revision
  if (binding) {
    const limit = Math.min(requestedLimit, 30)
    return {
      kind: 'plugin', limit,
      async read(keyword, page, cursor) {
        const result = await getPluginPage(source, 'searchSongs', { keyword, limit }, page, binding, cursor)
        if (!result) throw new PluginError('此平台的单曲搜索暂未启用')
        const list = result.items as MusicInfo[]
        return {
          source, page, limit, list, total: result.total ?? list.length, totalKnown: result.total !== undefined,
          allPage: result.total === undefined ? page : Math.ceil(result.total / limit),
          hasMore: result.hasMore, nextPage: result.hasMore ? page + 1 : null, nextCursor: result.continuation,
        }
      },
    }
  }
  if (!BUILTIN_PLATFORM_IDS.some(id => id === source)) throw new PluginError('此平台的单曲搜索暂未启用')
  const limit = getSearchPageSize(source, requestedLimit)
  return { kind: 'builtin', limit, read: (keyword, page) => search(source, keyword, page, limit) }
}

/** 协议聚合只读候选，入库由调用者在截取返回范围后完成。 */
export async function searchCandidates(source: string, keyword: string, target: number, revision: string | null) {
  const provider = await resolveSongSearch(source, revision ? 20 : 10, revision)
  if (provider.kind === 'builtin') return provider.read(keyword, 1)
  const songs = new Map<string | number, MusicInfo>()
  let cursor: string | undefined
  const deadline = performance.now() + 10_000
  for (let page = 1; page <= 5 && songs.size < target && performance.now() < deadline; page++) {
    try {
      const result = await provider.read(keyword, page, cursor)
      for (const item of result.list) songs.set(item.songmid, item)
      if (!result.nextCursor || cursor === result.nextCursor) break
      cursor = result.nextCursor
    } catch (error) {
      if (!songs.size) throw error
      return { list: [...songs.values()], incomplete: true }
    }
  }
  return { list: [...songs.values()] }
}
