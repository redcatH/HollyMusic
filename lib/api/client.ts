/**
 * 前端 API 客户端封装
 * 统一处理 /api/* 的 GET/POST/PATCH/DELETE，自动解析 ApiResponse<T>。
 */

import type { ApiResponse } from '@/lib/contracts'
import { ListenerError } from '@/lib/sdk/listener'

function buildQuery(params?: Record<string, string | number | undefined>): string {
  if (!params) return ''
  const pairs: [string, string][] = []
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') pairs.push([k, String(v)])
  }
  if (pairs.length === 0) return ''
  return '?' + new URLSearchParams(pairs).toString()
}

async function parseJson<T>(res: Response): Promise<T> {
  const json: ApiResponse<T> = await res.json()
  if (!json.success || json.data === undefined) {
    throw new ListenerError(res, json.error?.code ?? 'INVALID_RESPONSE', json.error?.message || '请求失败')
  }
  return json.data
}

export async function apiGet<T>(
  url: string,
  params?: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`/api/${url}${buildQuery(params)}`, { signal })
  return parseJson<T>(res)
}

export async function apiPost<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`/api/${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    ...(signal ? { signal } : {}),
  })
  return parseJson<T>(res)
}

export async function apiPatch<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${url}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  return parseJson<T>(res)
}

export async function apiPut<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/${url}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  return parseJson<T>(res)
}

export async function apiDelete<T>(
  url: string,
  params?: Record<string, string | number | undefined>
): Promise<T> {
  const res = await fetch(`/api/${url}${buildQuery(params)}`, { method: 'DELETE' })
  return parseJson<T>(res)
}
