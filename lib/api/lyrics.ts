/**
 * 歌词 API
 */

import { apiGet } from './client'

import type { LyricsData } from '@/lib/contracts'

export type { LyricsData } from '@/lib/contracts'

export function getLyrics(uid: string): Promise<LyricsData> {
  return apiGet<LyricsData>('lyrics', { id: uid })
}
