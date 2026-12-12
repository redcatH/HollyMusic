import type { DiscoverySource } from './catalog'
import type { MusicInfo } from './music'

export interface FavoriteSong {
  songId: string
  source: string | null
  starredAt: string
  musicInfo: MusicInfo | null
}

export interface HistoryEntry {
  id: number
  songId: string | null
  musicInfo: MusicInfo | null
  playedAt: string
}

export interface FavoritePlaylistInput {
  source: DiscoverySource
  playlistId: string
  name: string
  cover: string
  author: string
  songCount: number
}

export interface FavoritePlaylist extends FavoritePlaylistInput {
  createdAt: string
}

export interface PlaylistSummary {
  id: number
  name: string
  comment: string | null
  owner: string | null
  username: string
  isPublic: boolean
  songCount: number
  duration: number | null
  /** 用户自定义封面；当前未提供上传入口，预留给后续封面管理功能。 */
  coverArt: string | null
  /** 未设置自定义封面时，用于展示歌单第一首歌的封面。 */
  coverSongUid: string | null
  createdAt: string
}

export interface PlaylistEntryItem {
  id: number
  position: number
  songId: string
  musicInfo: MusicInfo | null
  addedAt: string
  addedBy: string | null
}

export interface PlaylistDetail extends PlaylistSummary {
  entries: PlaylistEntryItem[]
  allowedUsers: string[]
}

export interface PlaylistImportResult {
  playlistId: number
  totalRows: number
  added: number
  duplicates: number
  qualityFallback: number
  songCount: number
}
