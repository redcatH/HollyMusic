import { act, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useAudioProgress } from '@/hooks/useAudioFrames'
import { TimedLyricLine } from '@/components/player/TimedLyricLine'
import { findActiveLineIndex, parseLyrics } from '@/lib/utils/lrc'

it('逐字行兼容未标记行，异常时间回退到原文', () => {
  const lines = parseLyrics('[00:01]A B\n[00:03]原文\n[00:04]尾声',
    '[00:01]<100,300>A <400,200>B\n[00:03]<200,300>原<100,300>文')
  expect(lines[0].words).toEqual([
    { text: 'A ', start: 1.1, duration: 0.3 },
    { text: 'B', start: 1.4, duration: 0.2 },
  ])
  expect(lines.slice(1)).toEqual([{ time: 3, text: '原文' }, { time: 4, text: '尾声' }])
})

it('播放时只使用播放器时间，暂停或缓冲时保持，回拖和切歌后立即刷新', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const frame = vi.fn()
  vi.stubGlobal('requestAnimationFrame', frame)
  const container = document.createElement('div')
  const root = createRoot(container)
  const render = (time: number, text = '唱', start = 1) => {
    act(() => root.render(<TimedLyricLine words={[{ text, start, duration: 1 }]} time={time} />))
    return container.firstElementChild as HTMLElement
  }
  try {
    expect(render(1.5).className).toContain('bg-clip-text')
    const paused = container.innerHTML
    render(1.5)
    expect(container.innerHTML).toBe(paused)
    expect(render(2).className).toBe('')
    expect(render(0).className).toBe('text-muted-foreground')
    expect(render(1.75).className).toContain('bg-clip-text')
    expect(render(0, '新歌', 2).className).toBe('text-muted-foreground')
    expect(container.textContent).toBe('新歌')
    expect(frame).not.toHaveBeenCalled()
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('同一时刻优先高亮匹配原文的逐词行，普通行仍按最后一行高亮', () => {
  const lyric = '[00:01]Hello\n[00:01]你好\n[00:03]尾声'
  const lines = parseLyrics(lyric, '[00:01]<0,300>Hello\n[00:01]你好')
  expect(lines[0].words).toEqual([{ text: 'Hello', start: 1, duration: 0.3 }])
  expect(findActiveLineIndex(lines, 1.2)).toBe(0)
  expect(findActiveLineIndex(lines, 3)).toBe(2)
  expect(findActiveLineIndex(parseLyrics(lyric), 1.2)).toBe(1)
  expect(findActiveLineIndex(parseLyrics(lyric), 0)).toBe(-1)
})

it('相同时间的不同原文分别保留字时间', () => {
  const lines = parseLyrics('[00:01]A\n[00:01]B', '[00:01]<400,200>B\n[00:01]<0,300>A')
  expect(lines.map(l => l.words?.[0].start)).toEqual([1, 1.4])
})

it.each(['[00:01]<0,300>原文', '[00:01]<0,300>原文\n[00:03]<0,300>错词'])('逐词数据不完整或不匹配时保留纯文本 %s', timed => {
  const lines = parseLyrics('原文\n尾声', timed)
  expect(lines).toEqual([{ text: '原文', time: NaN }, { text: '尾声', time: NaN }])
  expect(findActiveLineIndex(lines, 5)).toBe(-1)
})

it('只有 LX 字时间或完整匹配的纯文本均可逐词播放', () => {
  const lx = '[00:01]<0,300>原文\n[00:02]<0,500>尾声'
  const lines = parseLyrics(null, lx)
  expect(lines.map(l => l.words?.[0].text)).toEqual(['原文', '尾声'])
  expect(parseLyrics('原文\n尾声', lx)).toEqual(lines)
})

it('负 offset 先加上字相对时间，再裁剪到播放起点', () => {
  const lx = '[offset:-500]\n[00:00.200]<400,300>原文'
  for (const lyric of [null, '[offset:-500]\n[00:00.200]原文']) {
    expect(parseLyrics(lyric, lx)).toEqual([
      { text: '原文', time: 0, words: [{ text: '原文', start: 0.1, duration: 0.3 }] },
    ])
  }
})

it('播放进度和逐词渲染共用一个动画帧，暂停时播放器取消待执行帧', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const frame = vi.fn((_tick: FrameRequestCallback) => 123)
  const cancel = vi.fn()
  vi.stubGlobal('requestAnimationFrame', frame)
  vi.stubGlobal('cancelAnimationFrame', cancel)
  const container = document.createElement('div')
  const root = createRoot(container)
  const audio = document.createElement('audio')
  Object.defineProperties(audio, { readyState: { value: 4 }, paused: { value: false } })
  audio.currentTime = 1.5
  const read = vi.spyOn(audio, 'currentTime', 'get')
  function Player({ playing }: { playing: boolean }) {
    const [time, setTime] = useState(0)
    const { startProgress, stopProgress } = useAudioProgress(
      useRef(audio), useRef(null), useRef({ onTimeUpdate: setTime }),
    )
    useEffect(() => {
      if (playing) startProgress()
      return stopProgress
    }, [playing, startProgress, stopProgress])
    return <TimedLyricLine words={[{ text: '唱', start: 1, duration: 1 }]} time={time} />
  }
  try {
    act(() => root.render(<Player playing />))
    expect(frame).toHaveBeenCalledOnce()
    act(() => frame.mock.calls[0][0](0))
    expect(read).toHaveBeenCalledOnce()
    expect(frame).toHaveBeenCalledTimes(2)
    expect(container.firstElementChild?.className).toContain('bg-clip-text')
    act(() => root.render(<Player playing={false} />))
    expect(cancel).toHaveBeenCalledWith(123)
    expect(container.firstElementChild?.className).toContain('bg-clip-text')
  } finally {
    act(() => root.unmount())
    read.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('不匹配的逐词轨不得改变普通行时间', () => {
  expect(parseLyrics('[00:01]普通行', '[offset:-500]\n[00:01]<0,300>其他歌词'))
    .toEqual([{ time: 1, text: '普通行' }])
})

it('同刻多行按实际起唱顺序切换，间隙和唱完后保留刚唱完的原文', () => {
  const lines = parseLyrics('[00:01]A\n[00:01]B\n[00:01]译文', '[00:01]<0,300>A\n[00:01]<400,200>B')
  expect([1.1, 1.2, 1.35, 1.4, 1.5, 2].map(t => findActiveLineIndex(lines, t))).toEqual([0, 0, 0, 1, 1, 1])
})

it('多声部重叠时选择较晚开始的词，短声部结束后回到仍在演唱的长声部', () => {
  const lines = parseLyrics(null, '[00:01]<300,200>B\n[00:01]<100,800>A')
  expect([1, 1.2, 1.4, 1.6, 2].map(t => findActiveLineIndex(lines, t))).toEqual([1, 1, 0, 1, 1])
})

it('逐词轨完整匹配才继承偏移，普通轨显式偏移优先', () => {
  const plain = '[00:01]A\n[00:03]B'
  const partial = '[offset:-500]\n[00:01]<0,300>A'
  const full = partial + '\n[00:03]<0,300>B'
  expect(parseLyrics(plain, partial).map(line => line.time)).toEqual([1, 3])
  expect(parseLyrics(plain, full).map(line => line.time)).toEqual([0.5, 2.5])
  expect(parseLyrics('[offset:0]\n' + plain, full).map(line => line.time)).toEqual([1, 3])
})
