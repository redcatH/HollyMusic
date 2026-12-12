import { expect, it } from 'vitest'
import { listenerMetrics, observeListener } from './listener-metrics'

it('失败不被吞掉，统计聚合未知平台而不保存原始名称', async () => {
  const before = listenerMetrics()['stream:other']?.requests ?? 0
  const response = new Response(null, { status: 503 })
  expect(await observeListener('stream', 'unknown-one', async () => response)).toBe(response)
  await expect(observeListener('stream', 'unknown-two', async () => { throw new Error('timeout') })).rejects.toThrow('timeout')
  expect(listenerMetrics()['stream:other'].requests).toBe(before + 2)
  expect(Object.keys(listenerMetrics()).join()).not.toContain('unknown')
})
