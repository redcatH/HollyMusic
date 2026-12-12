/**
 * 搜索 API
 */

import { apiGet } from './client'
import type { SearchResultData, SourceType } from '@/lib/contracts'

export type { SearchResultData } from '@/lib/contracts'

export function search(
  source: SourceType,
  keyword: string,
  page = 1,
  limit = 30,
  signal?: AbortSignal,
  cursor?: string,
): Promise<SearchResultData> {
  return apiGet<SearchResultData>('search', { source, keyword, page, limit, cursor }, signal)
}
