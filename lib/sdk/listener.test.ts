import { expect, it, vi } from 'vitest'
import { createListenerClient } from './listener'

it('反代前缀、路径、非 ASCII 查询和取消信号正确传递', async () => {
  const fetcher = vi.fn(async () => Response.json({ success: true, data: { tracks: [] } }))
  const api = createListenerClient('https://music.test/app/', fetcher)
  const signal = new AbortController().signal
  expect(await api.request('GET /api/discover/playlists/{id}', { path: { id: 'a/b' }, query: { source: 'kw' } }, signal)).toEqual({ tracks: [] })
  expect(fetcher).toHaveBeenCalledWith('https://music.test/app/api/discover/playlists/a%2Fb?source=kw',
    expect.objectContaining({ method: 'GET', signal, credentials: 'include' }))
  const url = api.urlFor('GET /api/search', { query: { source: 'kg', keyword: '歌 & +', cursor: 'a+b=' } })
  expect(new URL(url).searchParams.get('keyword')).toBe('歌 & +')
  expect(new URL(url).searchParams.get('cursor')).toBe('a+b=')
  expect(() => api.urlFor('GET /api/cover/{id}', { path: { id: '..' }, query: {} })).toThrow()
})

it('保留错误状态和重试时间，代理错误不暴露 HTML', async () => {
  const api = createListenerClient('https://music.test', async () => new Response('<html>', { status: 503, headers: { 'Retry-After': '2' } }))
  await expect(api.request('GET /api/auth/me', {})).rejects.toMatchObject({ status: 503, code: 'HTTP_ERROR', retryAfter: '2' })
})

it('媒体使用原生 Response，支持拖动和 HEAD，不解析 JSON', async () => {
  const fetcher = vi.fn(async () => new Response('ab', { status: 206 }))
  const api = createListenerClient('https://music.test', fetcher)
  const res = await api.media('GET /api/audio', { query: { uid: 'kg-1' }, headers: { Range: 'bytes=5-6' } })
  expect(fetcher).toHaveBeenCalledWith('https://music.test/api/audio?uid=kg-1', expect.objectContaining({ headers: { Range: 'bytes=5-6' } }))
  expect(res.status).toBe(206)
  expect(await res.text()).toBe('ab')
})
