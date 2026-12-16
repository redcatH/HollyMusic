/**
 * LRC 原始时间使用毫秒，Web 播放器使用秒。
 */

export interface LrcLine {
  time: number // 秒
  words?: LyricWord[]
  text: string
}

const LRC_TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const LRC_OFFSET_TAG = /\[offset:\s*(-?\d+)\]/i

interface LxWord {
  text: string
  offsetMs: number
  durationMs: number
}

export interface ParsedLyricLine {
  time: number
  text: string
  words?: LxWord[]
}

export interface ParsedLyric {
  offset: number
  lines: ParsedLyricLine[]
}

/** 保留原始时间，避免负 offset 将多个不同的起点提前截断为 0。 */
export function parseLrcTrack(text?: string | null): ParsedLyric {
  const lines: ParsedLyricLine[] = []
  if (!text) return { offset: 0, lines }
  const offset = Number(LRC_OFFSET_TAG.exec(text)?.[1] ?? 0)
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const content = raw.replace(LRC_TIME_TAG, '').trim()
    if (!content) continue
    for (const [, minutes, seconds, fraction] of raw.matchAll(LRC_TIME_TAG)) {
      const time = Number(minutes) * 60000 + Number(seconds) * 1000 + Number(fraction?.padEnd(3, '0') ?? 0)
      lines.push({ time, text: content })
    }
  }
  return { offset, lines: lines.sort((a, b) => a.time - b.time) }
}

export function parseLrc(lrcText: string | null | undefined): LrcLine[] {
  const { lines, offset } = parseLrcTrack(lrcText)
  return lines.map(({ time, text }) => ({ time: Math.max(0, time + offset) / 1000, text }))
}

/**
 * 纯文本歌词回退：tx/kw/mg 等音源常返回无时间轴文本（[!text] 前缀整体纯文本），
 * parseLrc 会全部丢弃导致「暂无歌词」。这里按行展示，time 置 NaN——
 * findActiveLineIndex 的比较对 NaN 恒为 false，永不高亮/滚动跟随。
 */
export function parsePlainText(lrcText: string | null | undefined): LrcLine[] {
  if (!lrcText) return []
  const lines: LrcLine[] = []
  for (const raw of lrcText.split(/\r\n|\r|\n/)) {
    const line = raw.trim().replace(/^\[!text\]/i, '').trim()
    if (line) lines.push({ time: Number.NaN, text: line })
  }
  return lines
}

/**
 * 二分查找当前时间对应的歌词行索引（time <= currentTime 的最后一行）。
 */
export function findActiveLineIndex(lines: LrcLine[], currentTime: number): number {
  if (lines.length === 0) return -1
  let lo = 0
  let hi = lines.length - 1
  let result = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= currentTime) {
      result = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  if (result <= 0 || lines[result - 1].time !== lines[result].time) return result

  // 同刻多声部优先当前正在唱的词，重叠时选较晚起唱的词。
  // 间隙延续最近结束的行，尚未开唱时预选最早起唱的行。
  let singing = -1, previous = -1, upcoming = -1
  let latestStart = -Infinity, latestEnd = -Infinity, earliestStart = Infinity
  for (let i = result; i >= 0 && lines[i].time === lines[result].time; i--) {
    for (const { start, duration } of lines[i].words ?? []) {
      const end = start + duration
      if (start > currentTime) {
        if (start < earliestStart) {
          earliestStart = start
          upcoming = i
        }
        break
      }
      if (end > currentTime && start > latestStart) {
        latestStart = start
        singing = i
      } else if (end <= currentTime && end > latestEnd) {
        latestEnd = end
        previous = i
      }
    }
  }
  if (singing >= 0) return singing
  if (previous >= 0) return previous
  return upcoming >= 0 ? upcoming : result
}

export interface LyricWord {
  text: string
  start: number
  duration: number
}

/** 解析 LX 行内的相对毫秒，Web 和 OpenSubsonic 共用同一套校验。 */
function parseLxWords(text: string): LxWord[] {
  const parts = text.split(/<(\d+),(\d+)(?:,\d+)?>/)
  if (parts.length < 4 || parts[0].trim()) return []
  const words: LxWord[] = []
  for (let i = 1; i < parts.length; i += 3) {
    const offsetMs = Number(parts[i])
    const durationMs = Number(parts[i + 1])
    if (!Number.isSafeInteger(offsetMs + durationMs) || offsetMs < (words.at(-1)?.offsetMs ?? 0)) return []
    if (parts[i + 2]) words.push({ text: parts[i + 2], offsetMs, durationMs })
  }
  return words.some(word => word.durationMs > 0) ? words : []
}

/** 只在原文和时间均匹配时补字时间，同时间戳的不同文本互不覆盖。 */
export function parseLyricTrack(lyric?: string | null, lxlyric?: string): ParsedLyric {
  const main = parseLrcTrack(lyric)
  if (!lxlyric) return main
  const timed = parseLrcTrack(lxlyric)
  for (const line of timed.lines) {
    const words = parseLxWords(line.text)
    line.text = line.text.replace(/<\d+,\d+(?:,\d+)?>/g, '').trim()
    if (!words.length) continue
    words[0].text = words[0].text.trimStart()
    words[words.length - 1].text = words[words.length - 1].text.trimEnd()
    const visible = words.filter(word => word.text)
    if (visible.length && visible.map(word => word.text).join('') === line.text) line.words = visible
  }
  if (!main.lines.length) {
    // 纯文本没有行时间可供定位，只有逐行完全对应时才能安全采用时间轴。
    const plain = parsePlainText(lyric)
    if (plain.length && (plain.length !== timed.lines.length ||
      plain.some((line, i) => line.text !== timed.lines[i].text))) return main
    return timed
  }
  const byLine = new Map<string, LxWord[]>()
  for (const { time, text, words } of timed.lines) {
    if (words) byLine.set(`${time}:${text}`, words)
  }
  for (const line of main.lines) {
    const words = byLine.get(`${line.time}:${line.text}`)
    if (words) line.words = words
  }
  if (!LRC_OFFSET_TAG.test(lyric ?? '') && main.lines.length === timed.lines.length &&
    main.lines.every((line, i) => line.words && timed.lines[i].words &&
      line.time === timed.lines[i].time && line.text === timed.lines[i].text)) {
    main.offset = timed.offset
  }
  return main
}

export function parseLyrics(lyric?: string | null, lxlyric?: string): LrcLine[] {
  const { lines, offset } = parseLyricTrack(lyric, lxlyric)
  if (!lines.length) return parsePlainText(lyric)
  return lines.map(({ time, text, words }) => {
    const startMs = time + offset
    const line: LrcLine = { time: Math.max(0, startMs) / 1000, text }
    if (words) {
      line.words = words.map(word => {
        const start = startMs + word.offsetMs
        return {
          text: word.text, start: Math.max(0, start) / 1000,
          duration: Math.max(0, word.durationMs + Math.min(0, start)) / 1000,
        }
      })
    }
    return line
  })
}
