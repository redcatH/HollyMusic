import { BUILTIN_PLATFORM_IDS } from '@/lib/platform-plugins'

type Totals = { requests: number; failures: number; totalMs: number; maxMs: number }
type Runtime = typeof globalThis & { hollyListenerStats?: Map<string, Totals> }
const runtime = globalThis as Runtime
const counters = runtime.hollyListenerStats ??= new Map<string, Totals>()

/** 按已知平台限界；不保留用户、歌曲、搜索词、原始 URL 或任意插件标识。 */
export async function observeListener<T extends { ok: boolean }>(
  operation: 'search' | 'stream', source: string, run: () => Promise<T>,
): Promise<T> {
  const platform = BUILTIN_PLATFORM_IDS.find(id => id === source) ?? 'other'
  const key = operation + ':' + platform
  const start = performance.now()
  let success = false
  try {
    const result = await run()
    success = result.ok
    return result
  } finally {
    const time = performance.now() - start
    const data = counters.get(key) ?? { requests: 0, failures: 0, totalMs: 0, maxMs: 0 }
    data.requests++
    if (!success) data.failures++
    data.totalMs += time
    data.maxMs = Math.max(data.maxMs, time)
    counters.set(key, data)
  }
}

export function listenerMetrics() {
  return Object.fromEntries([...counters].map(([key, data]) => [key, {
    requests: data.requests, failures: data.failures,
    successRate: (data.requests - data.failures) / data.requests,
    meanMs: Math.round(data.totalMs / data.requests), maxMs: Math.round(data.maxMs),
  }]))
}
