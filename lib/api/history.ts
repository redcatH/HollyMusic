/**
 * 播放历史 API
 */

import { apiGet, apiPost, apiDelete } from './client'
import type { HistoryEntry, MusicInfo } from '@/lib/contracts'

export type { HistoryEntry } from '@/lib/contracts'

export function listHistory(
  limit = 100,
  offset = 0
): Promise<{ list: HistoryEntry[]; total: number }> {
  return apiGet('history', { limit, offset })
}

export function reportPlay(musicInfo: MusicInfo): Promise<{ reported: boolean }> {
  return apiPost('history', { musicInfo })
}

export function clearHistory(): Promise<{ deleted: number }> {
  return apiDelete('history')
}

export function removeHistoryEntry(id: number): Promise<{ deleted: number }> {
  return apiDelete(`history/${id}`)
}
