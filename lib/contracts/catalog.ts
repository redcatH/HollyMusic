import type { Song, SourceType } from './music'

export type PluginCapability =
  | 'searchSongs' | 'searchPlaylists' | 'listPlaylistCategories' | 'listPlaylists'
  | 'getPlaylist' | 'listCharts' | 'getChart' | 'listRadioStations' | 'getRadioTracks'

export interface PublicPlatform {
  id: SourceType
  name: string
  capabilities: PluginCapability[]
  pluginCapabilities?: PluginCapability[]
  playable?: boolean
}

export interface CatalogItem {
  id: string
  name: string
  source: string
  author: string
  cover: string
  description: string
  songCount?: number
  playCount: number
}

export interface PlatformCatalogPage<T> {
  items: T[]
  hasMore: boolean
  total?: number
  nextCursor?: string
  collection?: CatalogItem
}

export interface DiscoveryToplist {
  id: string
  name: string
  description: string
  cover: string
  updateTime?: string
  source: DiscoverySource
}

export interface DiscoveryPlaylist {
  id: string
  name: string
  author: string
  description: string
  cover: string
  playCount: number
  /** 音源列表直接返回的曲目数；未返回时保持为空，避免把未知数显示成 0。 */
  songCount?: number
  source: DiscoverySource
}

export type DiscoveryPlaylistSort = 'recommend' | 'hot' | 'new' | 'collect' | 'soar'
export interface DiscoveryPlaylistFilter { tag?: string; sort?: DiscoveryPlaylistSort; keyword?: string }

/** 发现页支持的音乐平台。 */
export type DiscoverySource = string

export interface DiscoveryCollectionDetail {
  id: string
  name: string
  description: string
  cover: string
  author: string
  updateTime?: string
  tracks: Song[]
}
