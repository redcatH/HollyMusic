import { describe, expect, it } from 'vitest'
import { normalizeLyricResult, normalizeStructuredLyricText } from './lyric-normalize'

describe('normalizeStructuredLyricText', () => {
  it('将音源序列化的无时间轴结构化歌词还原为纯文本', () => {
    const normalized = normalizeStructuredLyricText(JSON.stringify([
      {
        lang: 'zh',
        synced: false,
        line: [
          { text: '[!text]你是我永远的痛' },
          { text: '深藏在心底的秘密' },
        ],
      },
    ]))

    expect(normalized).toBe('你是我永远的痛\n深藏在心底的秘密')
  })

  it('保留结构化歌词的毫秒时间轴并转换为 LRC', () => {
    const normalized = normalizeStructuredLyricText(JSON.stringify([
      {
        kind: 'main',
        synced: true,
        line: [{ start: 62_340, value: '带时间轴的一行' }],
      },
    ]))

    expect(normalized).toBe('[01:02.340]带时间轴的一行')
  })

  it('不改变普通歌词', () => {
    expect(normalizeStructuredLyricText('[00:01.00]普通歌词')).toBe('[00:01.00]普通歌词')
  })

  it('移除仅供 LX 前端识别的纯文本标记', () => {
    expect(normalizeStructuredLyricText('[!text]普通歌词')).toBe('普通歌词')
  })
})

it.each(['', '   ', null, undefined, '[!text]'])('自定义源原文为 %s 时从逐词字段恢复普通歌词', lyric => {
  const lxlyric = '[00:01]<0,300>你<300,400>好'
  expect(normalizeLyricResult({ lyric, lxlyric })).toEqual({ lyric: '[00:01]你好', lxlyric, tlyric: null })
})

it('过滤无法匹配的字时间，保留原文和翻译', () => {
  expect(normalizeLyricResult({ lyric: '[00:01]A', lxlyric: '[00:01]<0,300>B', tlyric: '翻译' }))
    .toEqual({ lyric: '[00:01]A', tlyric: '翻译' })
})

it('时间戳和元数据不能单独作为歌词，保留纯文本和有效逐词轨', () => {
  expect(normalizeLyricResult({ lxlyric: '[00:01]<0,200>' })).toBeNull()
  expect(normalizeLyricResult('[ti:Song]\n[offset:-10]\n[00:03]')).toBeNull()
  expect(normalizeLyricResult('纯音乐，请欣赏')?.lyric).toBe('纯音乐，请欣赏')
  expect(normalizeLyricResult({ lyric: '[00:01]', lxlyric: '[00:01]<0,200>A' })?.lyric).toBe('[00:01]A')
})
