import { apiDelete, apiGet, apiPost } from './client'
import type { DiscoverySource, FavoritePlaylist, FavoritePlaylistInput } from '@/lib/contracts'

export type { FavoritePlaylist, FavoritePlaylistInput } from '@/lib/contracts'

export function listFavoritePlaylists(): Promise<{ list: FavoritePlaylist[] }> {
  return apiGet('playlists/favorites')
}

export function saveFavoritePlaylist(playlist: FavoritePlaylistInput): Promise<FavoritePlaylist> {
  return apiPost('playlists/favorites', playlist)
}

export function removeFavoritePlaylist(source: DiscoverySource, playlistId: string): Promise<{ removed: true }> {
  return apiDelete('playlists/favorites', { source, playlistId })
}
