import type { PluginCapability, PluginInput } from '../../lib/platform-plugins'

interface Host {
  platform: string
  request(url: string, options?: { method?: 'GET' | 'POST'; body?: Record<string, unknown>; headers?: Record<string, string>; responseType?: 'json' | 'text' }): Promise<unknown>
  storage: {
    get(key: string): Promise<string | null>
    set(key: string, value: string, options?: { ttl?: number }): Promise<void>
    delete(key: string): Promise<void>
  }
}

interface Entry {
  id: string
  name: string
  artist?: string
  album?: string
  durationMs?: number
  author?: string
  cover?: string
  description?: string
  playCount?: number
  qualities?: Array<string | { type: string; size?: string; sizeBytes?: number; hash?: string }>
  hash?: string
  strMediaMid?: string
  albumMid?: string
  albumAudioId?: string | number
  copyrightId?: string
  upstreamSongId?: string | number
  songCount?: number
}

interface Page {
  items: Entry[]
  hasMore: boolean
  nextCursor?: string
  total?: number
  collection?: Entry
}

type Handler = (input: PluginInput, host: Host) => Page | Promise<Page>

declare global {
  const holly: {
    register(plugin: {
      apiVersion: 1
      id: string
      name: string
      version: string
      platforms: {
        id: string
        name: string
        origins: string[]
        handlers: Partial<Record<PluginCapability, Handler>>
      }[]
    }): void
  }
}
