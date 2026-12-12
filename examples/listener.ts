import { createListenerClient } from '../lib/sdk/listener.ts'

// 由应用注入已经登录的会话；播放器可直接使用返回的媒体地址。
export async function findTrack(client: ReturnType<typeof createListenerClient>, keyword: string, signal?: AbortSignal) {
  const platforms = await client.request('GET /api/platforms', {}, signal)
  const source = platforms.find(p => p.playable !== false && p.capabilities.includes('searchSongs'))?.id
  if (!source) return null
  const page = await client.request('GET /api/search', { query: { source, keyword, limit: 20 } }, signal)
  const song = page.list[0]
  if (!song) return null
  const playback = await client.request('POST /api/music-url', { body: { uid: song.uid, quality: '320k' } }, signal)
  // 仅 proxy 请求可附带本站凭证。
  const url = playback.mode === 'direct' ? playback.url : client.urlFor('GET /api/audio', { query: { uid: song.uid, quality: '320k', v: '2' } })
  return { song, url, mode: playback.mode }
}
