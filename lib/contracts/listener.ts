import type {
  CatalogItem, DiscoveryCollectionDetail, DiscoveryPlaylist, DiscoveryPlaylistFilter, DiscoveryToplist,
  PlatformCatalogPage, PluginCapability, PublicPlatform,
} from './catalog'
import type {
  FavoritePlaylist, FavoritePlaylistInput, FavoriteSong, HistoryEntry, PlaylistDetail, PlaylistSummary,
} from './library'
import type { LyricsData, MusicInfo, QualityType, SearchResultData, Song, TrackData, TrackQualities } from './music'
import type { DeviceTokens, ListenerDevice, LoginData, MeResponse } from './session'

type OffsetPage = { limit?: number; offset?: number }
type ListPage<T> = { list: T[]; total: number }
type PlaylistPath = { id: number }
type DiscoveryPath = { id: string }
type DiscoveryQuery = { source?: string }
type AudioQuery = { uid: string; quality?: QualityType; exact?: '1'; surround?: '1'; v?: string }

type CatalogQuery = {
  source: string
  limit?: number
  page?: number
  cursor?: string
  refresh?: '1'
  categoryId?: string
} & (
  | { capability: 'searchSongs' | 'searchPlaylists'; keyword: string }
  | { capability: 'getPlaylist' | 'getChart' | 'getRadioTracks'; id: string }
  | { capability: Exclude<PluginCapability, 'searchSongs' | 'searchPlaylists' | 'getPlaylist' | 'getChart' | 'getRadioTracks'> }
)

/** 听众 JSON 接口。data 对应 ApiResponse<T> 内的成功数据，path 参数须按段编码。 */
export interface ListenerApi {
  'POST /api/v1/auth/login': {
    body: { username: string; password: string; deviceName: string }
    data: DeviceTokens & LoginData
  }
  'POST /api/v1/auth/refresh': { body: { refreshToken: string }; data: DeviceTokens }
  'GET /api/v1/auth/me': { data: { username: string; deviceId: string; mustChangePassword: boolean } }
  'POST /api/v1/auth/logout': { data: { ok: true } }
  'POST /api/v1/auth/logout-all': { data: { ok: true } }
  'GET /api/v1/auth/devices': { data: { list: ListenerDevice[] } }
  'DELETE /api/v1/auth/devices/{id}': { path: { id: string }; data: { ok: true } }
  'POST /api/music-url': {
    body: { uid: string; quality?: QualityType; surround?: boolean }
    data: { url: string; quality: QualityType; mode: 'direct' | 'proxy' }
  }
  'GET /api/auth/me': { data: MeResponse }
  'POST /api/auth/login': { body: { username: string; password: string }; data: LoginData }
  'POST /api/auth/logout': { data: { ok: true } }
  'POST /api/auth/heartbeat': { data: { ok: true } }
  'POST /api/auth/change-password': { body: { currentPassword: string; newPassword: string }; data: { ok: true } }

  'GET /api/platforms': { data: PublicPlatform[] }
  'GET /api/platforms/catalog': { query: CatalogQuery; data: PlatformCatalogPage<CatalogItem | Song> }
  'GET /api/search-sources': { data: { sources: string[]; searchLimit: number } }
  'GET /api/search': {
    query: { source: string; keyword: string; page?: number; limit?: number; cursor?: string }
    data: SearchResultData
  }
  'GET /api/random': { query: { size?: number }; data: { list: Song[]; size: number } }
  'GET /api/discover/toplists': { query: DiscoveryQuery; data: DiscoveryToplist[] }
  'GET /api/discover/toplists/{id}': { path: DiscoveryPath; query: DiscoveryQuery; data: DiscoveryCollectionDetail }
  'GET /api/discover/playlists': {
    query: DiscoveryQuery & DiscoveryPlaylistFilter & { page?: number; limit?: number }
    data: DiscoveryPlaylist[]
  }
  'GET /api/discover/playlists/{id}': { path: DiscoveryPath; query: DiscoveryQuery; data: DiscoveryCollectionDetail }
  'GET /api/track': { query: { uid: string }; data: TrackData }
  'POST /api/track': { body: { uids: string[] }; data: TrackQualities }
  'GET /api/lyrics': { query: { id: string }; data: LyricsData }

  'GET /api/favorites': { query: OffsetPage & { q?: string }; data: ListPage<FavoriteSong> }
  'POST /api/favorites': { body: { id: string }; data: { starred: true } }
  'DELETE /api/favorites': { query: { id: string }; data: { starred: false } }
  'GET /api/history': { query: OffsetPage; data: ListPage<HistoryEntry> }
  'POST /api/history': { body: { musicInfo: MusicInfo }; data: { reported: true } }
  'DELETE /api/history': { data: { deleted: number } }
  'DELETE /api/history/{id}': { path: { id: number }; data: { deleted: number } }

  'GET /api/playlists': { data: { list: PlaylistSummary[] } }
  'POST /api/playlists': { body: { name: string }; data: PlaylistSummary }
  'GET /api/playlists/{id}': { path: PlaylistPath; data: PlaylistDetail }
  'PATCH /api/playlists/{id}': {
    path: PlaylistPath
    body: { name?: string; comment?: string; public?: boolean }
    data: { updated: true }
  }
  'DELETE /api/playlists/{id}': { path: PlaylistPath; data: { deleted: true } }
  'POST /api/playlists/{id}/songs': { path: PlaylistPath; body: { songIds: string[] }; data: { added: true } }
  'DELETE /api/playlists/{id}/songs': { path: PlaylistPath; query: { entryId: number }; data: { removed: true } }
  'GET /api/playlists/favorites': { data: { list: FavoritePlaylist[] } }
  'POST /api/playlists/favorites': { body: FavoritePlaylistInput; data: FavoritePlaylist }
  'DELETE /api/playlists/favorites': { query: { source: string; playlistId: string }; data: { removed: true } }
}

/** 媒体流不走 JSON 解包；文件下载只声明按 uid 请求的方式。 */
export interface ListenerMedia {
  'GET /api/audio': { query: AudioQuery; headers?: { Range?: string } }
  'HEAD /api/audio': { query: AudioQuery; headers?: { Range?: string } }
  'GET /api/cover/{id}': { path: { id: string }; query: { v?: string } }
  'GET /api/download': { query: { uid: string; quality?: QualityType } }
  'HEAD /api/download': { query: { uid: string; quality?: QualityType } }
}
