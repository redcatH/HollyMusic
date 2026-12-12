import type { ApiResponse, ListenerApi, ListenerMedia } from '../contracts/index.ts'

type Operation = ListenerApi & ListenerMedia
type Input<K extends keyof Operation> = Omit<Operation[K], 'data'>
type Transport = (url: string, init: RequestInit) => Promise<Response>

export class ListenerError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfter: string | null

  constructor(response: Response, code: string, message: string) {
    super(message)
    this.name = 'ListenerError'
    this.status = response.status
    this.code = code
    this.retryAfter = response.headers?.get('retry-after') ?? null
  }
}

/** 实例地址可带反代前缀。原生客户端通过 transport 传入自己的 Cookie 会话。 */
export function createListenerClient(baseUrl: string, transport: Transport = (url, init) => fetch(url, init)) {
  const base = new URL(baseUrl)
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('无效的实例地址')
  }

  function urlFor<K extends keyof Operation>(operation: K, input: Input<K>): string {
    const path = 'path' in input ? input.path as Record<string, string | number> : {}
    const route = operation.split(' ')[1].replace(/\{(\w+)\}/g, (_, key: string) => {
      const value = path[key]
      if (value == null || ['', '.', '..'].includes(String(value))) throw new Error('无效的路径参数: ' + key)
      return encodeURIComponent(String(value))
    })
    const url = new URL(base.href)
    url.pathname = base.pathname.replace(/\/+$/, '') + route
    if ('query' in input && input.query) {
      for (const [key, value] of Object.entries(input.query)) {
        if (value !== undefined) url.searchParams.set(key, String(value))
      }
    }
    return url.href
  }

  async function request<K extends keyof ListenerApi>(
    operation: K, input: Input<K>, signal?: AbortSignal,
  ): Promise<ListenerApi[K]['data']> {
    const res = await transport(urlFor(operation, input), {
      method: operation.split(' ')[0], credentials: 'include', signal,
      ...('body' in input ? { body: JSON.stringify(input.body), headers: { 'Content-Type': 'application/json' } } : {}),
    })
    const envelope: ApiResponse<ListenerApi[K]['data']> | null = await res.json().catch(error => {
      if (signal?.aborted) throw error
      return null
    })
    if (!res.ok || !envelope?.success || envelope.data === undefined) {
      throw new ListenerError(res, envelope?.error?.code ?? (res.ok ? 'INVALID_RESPONSE' : 'HTTP_ERROR'),
        envelope?.error?.message ?? '请求失败: ' + res.status)
    }
    return envelope.data
  }

  function media<K extends keyof ListenerMedia>(operation: K, input: Input<K>, signal?: AbortSignal): Promise<Response> {
    const headers = 'headers' in input ? input.headers as HeadersInit : undefined
    return transport(urlFor(operation, input), { method: operation.split(' ')[0], credentials: 'include', signal, headers })
  }

  return { request, media, urlFor }
}

/** 原生客户端专用。令牌由调用方从系统安全存储读取，不发送 Cookie 或跟随重定向。 */
export function createDeviceClient(baseUrl: string, accessToken: () => string | null, transport: Transport = fetch) {
  const base = new URL(baseUrl)
  if (base.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
    throw new Error('设备登录必须使用 HTTPS')
  }
  return createListenerClient(baseUrl, (url, init) => {
    const headers = new Headers(init.headers)
    const token = accessToken()
    if (token && !/\/api\/v1\/auth\/(login|refresh)$/.test(new URL(url).pathname)) {
      headers.set('Authorization', 'Bearer ' + token)
    }
    return transport(url, { ...init, headers, credentials: 'omit', redirect: 'error' })
  })
}
