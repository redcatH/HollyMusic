/**
 * 收藏 API
 */

import { apiGet, apiPost, apiDelete } from './client'
import type { FavoriteSong } from '@/lib/contracts'

export type { FavoriteSong } from '@/lib/contracts'

export function listFavorites(
  limit = 200,
  offset = 0,
  query?: string
): Promise<{ list: FavoriteSong[]; total: number }> {
  return apiGet('favorites', { limit, offset, q: query })
}

export function starSong(uid: string): Promise<{ starred: boolean }> {
  return apiPost('favorites', { id: uid })
}

export function unstarSong(uid: string): Promise<{ starred: boolean }> {
  return apiDelete('favorites', { id: uid })
}
