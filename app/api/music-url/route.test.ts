/**
 * app/api/music-url/route.ts 集成测试
 *
 * 鉴权（未登录 401 / 已登录放行）+ 参数校验 + 正常取链路。
 * 通过 vi.mock 隔离 requireUser / music-source-manager / urlCache，不触达真实 DB/网络/缓存。
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// --- mock requireUser / AuthError -----------------------------------------

type AuthMode = 'ok' | 'unauth'

let authMode: AuthMode = 'ok'
let direct = false
let probe: boolean | null = null
const verify = vi.hoisted(() => vi.fn())
vi.mock('@/lib/server/audio-probe', () => ({ verifyMusicAudio: verify }))
const cacheRead = vi.hoisted(() => vi.fn())
vi.mock('@/lib/services/system-settings', () => ({ getSystemSetting: async (key: string) => key === 'music.directPlayback' ? direct : probe }))
vi.mock('@/lib/db', () => ({
  resolveMusicInfoById: async () => musicInfo,
  getStorageSongmidForMusicInfo: (song: { songmid: string }) => song.songmid,
}))

class MockAuthError extends Error {
  statusCode = 401
  constructor(message = '未登录') {
    super(message)
    this.name = 'AuthError'
  }
}

vi.mock('@/lib/services/user-context', () => ({
  requireUser: vi.fn(async () => {
    if (authMode === 'unauth') throw new MockAuthError('未登录')
    return { username: 'tester' }
  }),
  AuthError: MockAuthError,
}))

// --- mock urlCache（避免用例间缓存串扰） ------------------------------------

vi.mock('@/lib/cache-manager', () => ({
  urlCache: {
    get: cacheRead,
    set: vi.fn(() => {}),
  },
}))

// --- mock music-source-manager ---------------------------------------------

vi.mock('@/lib/music-source-manager', () => ({
  musicSourceManager: {
    isInitialized: vi.fn(() => true),
    initialize: vi.fn(async () => {}),
    resolveMusicUrl: vi.fn(async (_song, _qualities, validate) => {
      const candidate = { url: 'https://CDN.example.com:443/play?sig=a%2Fb+C&x=1&x=2', quality: '128k' }
      await validate(candidate)
      return candidate
    }),
  },
}))

// --- 辅助 ------------------------------------------------------------------

function makePostRequest(body: unknown): NextRequest {
  return new NextRequest(new URL('http://localhost:3000/api/music-url'), {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  })
}

const musicInfo = {
  name: '杀死那个石家庄人',
  interval: '03:30',
  singer: '万能青年旅店',
  source: 'kw',
  songmid: '196030664',
}

// 延迟导入，确保 vi.mock 先生效
const { POST } = await import('./route')

describe('POST /api/music-url', () => {
  beforeEach(() => {
    authMode = 'ok'
    direct = false
    probe = null
    verify.mockReset()
    cacheRead.mockReset()
  })

  it('未登录返回 401', async () => {
    authMode = 'unauth'
    const res = await POST(makePostRequest({ musicInfo }))
    expect(res.status).toBe(401)
    const json = await res.json()
    expect(json.success).toBe(false)
    expect(json.error.code).toBe('UNAUTHORIZED')
  })

  it('已登录但缺少 musicInfo 返回 400', async () => {
    const res = await POST(makePostRequest({}))
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.success).toBe(false)
  })

  it('默认关闭时 UID 和旧入口只返回中转，不能读取已缓存的直链', async () => {
    cacheRead.mockReturnValue({ url: 'https://upstream.example.com/secret' })
    for (const input of [{ musicInfo }, { uid: 'kw-196030664' }]) {
      const res = await POST(makePostRequest(input))
      expect(res.headers.get('cache-control')).toContain('no-store')
      expect((await res.json()).data).toEqual({ url: '/api/audio?uid=kw-196030664&quality=320k&v=2', mode: 'proxy', quality: '320k' })
    }
    expect(verify).not.toHaveBeenCalled()
    expect(cacheRead).not.toHaveBeenCalled()
  })

  it('默认探测实际候选音质与时长，客户端不能跳过探测', async () => {
    direct = true
    const res = await POST(makePostRequest({ musicInfo, quality: '320k', directPlaybackProbe: false }))
    expect(res.status).toBe(200)
    expect(verify).toHaveBeenCalledWith((await res.json()).data.url, '128k', expect.any(AbortSignal), 210)
  })

  it('没有候选通过探测时不发放直链', async () => {
    direct = true
    verify.mockRejectedValue(new Error('音质不符'))
    const res = await POST(makePostRequest({ musicInfo }))
    expect(res.status).toBe(502)
    expect(await res.text()).not.toContain('sig=')
  })

  it('管理员关闭探测后直接返回原始签名地址', async () => {
    probe = false
    const fetchAudio = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('禁止探测'))
    direct = true
    const res = await POST(makePostRequest({ musicInfo, quality: '128k' }))
    expect(verify).not.toHaveBeenCalled()
    expect(fetchAudio).not.toHaveBeenCalled()
    fetchAudio.mockRestore()
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.data).toMatchObject({ mode: 'direct', url: 'https://CDN.example.com:443/play?sig=a%2Fb+C&x=1&x=2', quality: '128k' })
  })
})
