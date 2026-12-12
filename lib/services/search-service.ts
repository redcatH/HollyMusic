import { searchCache } from '@/lib/cache-manager'
import { getSearchCacheTTL } from '@/lib/cache-config'
import { getStorageSongmidForMusicInfo, upsertMusicInfosInTransaction } from '@/lib/db'
import { logger } from '@/lib/logger'
import type { SearchResultData, SourceType } from '@/lib/contracts'
import { PluginError } from '@/lib/server/platform-plugin-contract'
import { persistPluginSongs, getPluginBinding } from './platform-catalog'
import { resolveSongSearch } from './song-search'

const pendingPages = new Map<string, Promise<SearchResultData>>()

export class SearchStorageError extends Error {}

/** Web 搜索服务：同一页共享上游请求和入库事务，只有成功数据才能缓存。 */
export async function searchSongs(source: SourceType, keyword: string, page: number, requestedLimit: number, continuation?: string): Promise<SearchResultData> {
  const revision = await getPluginBinding(source, 'searchSongs')
  if (continuation && !revision) throw new PluginError('平台内容已变更，请重新搜索', 409)
  const provider = await resolveSongSearch(source, requestedLimit, revision)
  if (provider.kind === 'plugin') {
    const result = await provider.read(keyword, page, continuation)
    return { ...result, list: await persistPluginSongs(result.list) }
  }
  const { limit } = provider
  const key = `search:v3:${source}:${encodeURIComponent(keyword)}:${page}:${limit}`
  const cached = searchCache.get(key) as SearchResultData | null
  if (cached) return cached
  const existing = pendingPages.get(key)
  if (existing) return existing

  const pending = (async () => {
    const result = await provider.read(keyword, page)
    try {
      await upsertMusicInfosInTransaction(result.list)
    } catch (error) {
      logger.error('search music info batch upsert failed', error)
      throw new SearchStorageError('搜索结果入库失败')
    }
    const enriched: SearchResultData = {
      ...result,
      list: result.list.map(song => ({ ...song, uid: `${song.source}-${getStorageSongmidForMusicInfo(song)}` })),
    }
    searchCache.set(key, enriched, getSearchCacheTTL())
    logger.debug('[search] page loaded', { source, page, limit, count: enriched.list.length, hasMore: enriched.hasMore })
    return enriched
  })().finally(() => pendingPages.delete(key))
  pendingPages.set(key, pending)
  return pending
}
