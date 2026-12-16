import { afterEach, expect, it, vi } from 'vitest'
import { musicSourceManager } from './music-source-manager'
import type { MusicInfo } from './types/music'

const song: MusicInfo = {
  source: 'tx', songmid: 'abc', name: '测试', singer: '歌手',
  interval: '03:00', types: [], _types: {}, typeUrl: {},
}
const plain = { lyric: '[00:01]Hello', tlyric: '[00:01]你好' }
const timed = { lyric: '[00:01.000]Hello', lxlyric: '[00:01]<0,300>Hello', tlyric: null }

function sources(...providers: (() => unknown)[]) {
  const manager = Object.create(Object.getPrototypeOf(musicSourceManager)) as typeof musicSourceManager
  return Object.assign(manager, {
    initialized: true, checkConfigChanged: () => false,
    instances: providers.map((getLyric, i) => ({
      initialized: true, simulator: { getLyric }, config: { name: String(i) }, sourceInfo: { sources: { tx: {} } },
    })),
  }) as typeof musicSourceManager
}

afterEach(() => { vi.useRealTimers() })

it.each([plain, { ...plain, tlyric: null }, timed])('首个有效结果直接返回，不访问低优先级脚本 %j', async first => {
  const last = vi.fn(() => ({ ...timed, tlyric: plain.tlyric }))
  const manager = sources(() => first, last)
  expect(await manager.getLyric(song)).toEqual(first)
  expect(last).not.toHaveBeenCalled()
})

it('无效结果依次回退，只有 lxlyric 时还原普通歌词，不保留其他来源的翻译', async () => {
  const manager = sources(() => null, () => ({ lyric: '', tlyric: plain.tlyric }), () => ({ lxlyric: timed.lxlyric }))
  expect(await manager.getLyric(song)).toEqual({ ...timed, lyric: plain.lyric })
})

it('保留单次超时，忽略迟到的脚本结果并清理定时器', async () => {
  vi.useFakeTimers()
  let finish!: (value: typeof timed) => void
  const slow = () => new Promise(resolve => { finish = resolve })
  const next = vi.fn(() => plain)
  const manager = sources(slow, next)
  const status = { failed: false }
  const pending = manager.getLyric(song, 5000, status)
  await vi.advanceTimersByTimeAsync(4999)
  expect(next).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(await pending).toEqual(plain)
  expect(status.failed).toBe(true)
  finish(timed)
  expect(await pending).toEqual(plain)
  expect(vi.getTimerCount()).toBe(0)
})
