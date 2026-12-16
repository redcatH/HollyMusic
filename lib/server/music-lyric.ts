import { promisify } from 'util'
import { inflate } from 'zlib'
import { decryptQrc } from 'qrc-decoder'
import { eapi } from '../music-core/dist/wy-eapi.js'
import type { LyricRequestStatus } from './lyric-normalize'
import { logger } from '@/lib/logger'
import { parseLrcTrack } from '@/lib/utils/lrc'
import type { MusicInfo } from '@/lib/types/music'

export type NativeLyricResult = { lyric: string; tlyric: string | null; lxlyric?: string }

type KuwoLyricLine = {
  time?: unknown
  lineLyric?: unknown
}

type KugouLyricCandidate = {
  id?: unknown
  accesskey?: unknown
  krctype?: unknown
  contenttype?: unknown
  song?: unknown
  singer?: unknown
}

const REQUEST_TIMEOUT = 5_000
const inflateAsync = promisify(inflate)

function formatLrcTimestamp(milliseconds: number): string {
  const total = Math.max(0, Math.round(milliseconds))
  const minutes = Math.floor(total / 60_000)
  const seconds = Math.floor((total % 60_000) / 1_000)
  const fraction = total % 1_000
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(fraction).padStart(3, '0')}`
}

async function fetchWithTimeout(status: LyricRequestStatus, url: string, init: RequestInit): Promise<Response | null> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT) })
  if (!response.ok) status.failed = true
  return response.ok ? response : null
}

function decodeBase64(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  try {
    return Buffer.from(value, 'base64').toString('utf8').trim()
  } catch {
    return ''
  }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number(decimal)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
}

function parseIntervalSeconds(interval: string): number {
  const parts = interval.split(':').map(Number)
  if (parts.some(Number.isNaN)) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return Number(interval) || 0
}

function comparable(value: string): string {
  return value.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

function titleMatches(candidate: string, expected: string): boolean {
  const candidateValue = comparable(candidate)
  const expectedValue = comparable(expected)
  return Boolean(candidateValue && expectedValue && (candidateValue.includes(expectedValue) || expectedValue.includes(candidateValue)))
}

function artistMatches(candidate: string, expected: string): boolean {
  const candidateValue = comparable(candidate)
  const expectedValue = comparable(expected)
  if (!candidateValue || !expectedValue) return true
  return candidateValue.includes(expectedValue) || expectedValue.includes(candidateValue)
}

/** 将酷我移动端的 `{ data: { lrclist } }` 响应转换为标准 LRC。 */
export function parseKuwoLyricsPayload(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const data = (payload as { data?: unknown }).data
  if (!data || typeof data !== 'object') return null
  const lyricList = (data as { lrclist?: unknown }).lrclist
  if (!Array.isArray(lyricList)) return null

  const lines = lyricList
    .filter((line): line is KuwoLyricLine => Boolean(line) && typeof line === 'object')
    .map(line => {
      const content = typeof line.lineLyric === 'string' ? line.lineLyric.trim() : ''
      const seconds = typeof line.time === 'number' ? line.time : Number(line.time)
      if (!content || !Number.isFinite(seconds)) return null
      return `[${formatLrcTimestamp(seconds * 1_000)}]${content}`
    })
    .filter((line): line is string => line !== null)

  return lines.length > 0 ? lines.join('\n') : null
}

// YRC 前置绝对时间，MRC/QRC 后置绝对时间，KRC 前置行内偏移。统一为 LX 行内毫秒。
export function parseTimedLyrics(text: string, format: 'yrc' | 'mrc' | 'qrc' | 'krc'): NativeLyricResult | null {
  const plain: string[] = []
  const timed: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const match = raw.match(/^\s*\[(\d+),\d+\](.*)$/)
    if (!match) continue
    const start = Number(match[1])
    const tag = `[${formatLrcTimestamp(start)}]`
    const marker = (_: string, time: string, duration: string) =>
      `<${Math.max(0, Number(time) - start)},${duration}>`
    let body = match[2]
    if (format === 'yrc') body = body.replace(/\((\d+),(\d+),\d+\)/g, marker)
    if (format === 'mrc' || format === 'qrc') {
      let cursor = 0
      let words = ''
      for (const word of body.matchAll(/\((\d+),(\d+)\)/g)) {
        words += marker('', word[1], word[2]) + body.slice(cursor, word.index)
        cursor = word.index + word[0].length
      }
      body = words + body.slice(cursor)
    }
    if (format === 'krc') body = body.replace(/<(\d+),(\d+),\d+>/g, '<$1,$2>')
    const content = body.replace(/<\d+,\d+>/g, '').trim()
    if (!content) continue
    plain.push(tag + content)
    timed.push(tag + body)
  }
  const offset = text.match(/^\s*(\[offset:\s*-?\d+\])/im)?.[1]
  if (!plain.length) return null
  if (offset) {
    plain.unshift(offset)
    timed.unshift(offset)
  }
  const lxlyric = timed.join('\n')
  return {
    lyric: plain.join('\n'), tlyric: null,
    ...(/<\d+,\d+>/.test(lxlyric) && { lxlyric }),
  }
}

/** 咪咕 MRC 的 XXTEA 解密；实现与 lxserver 保持相同的歌曲源协议。 */
function decryptMiguMrc(data: string): string {
  if (data.length < 32) return data

  // tsconfig 仍以 ES2017 为目标，故不用 BigInt 字面量；Node 运行时支持 BigInt。
  const bigint = BigInt
  const zero = bigint(0)
  const one = bigint(1)
  const three = bigint(3)
  const six = bigint(6)
  const fiftyTwo = bigint(52)
  const two = bigint(2)
  const four = bigint(4)
  const five = bigint(5)
  const eight = bigint(8)
  const sixtyFour = bigint(64)
  const byteMask = bigint(255)
  const delta = bigint('2654435769')
  const key = [
    bigint('27303562373562475'), bigint('18014862372307051'), bigint('22799692160172081'),
    bigint('34058940340699235'), bigint('30962724186095721'), bigint('27303523720101991'),
    bigint('27303523720101998'), bigint('31244139033526382'), bigint('28992395054481524'),
  ]
  const max = bigint('9223372036854775807')
  const min = bigint('-9223372036854775808')
  const toLong = (value: bigint): bigint => {
    if (value > max) return toLong(value - (one << sixtyFour))
    if (value < min) return toLong(value + (one << sixtyFour))
    return value
  }
  const values: bigint[] = []
  for (let index = 0; index + 16 <= data.length; index += 16) values.push(toLong(BigInt(`0x${data.slice(index, index + 16)}`)))
  if (!values.length) return data

  let current = values[0]
  let sum = toLong((six + fiftyTwo / bigint(values.length)) * delta)
  while (sum !== zero) {
    const keyIndex = toLong((sum >> two) & three)
    for (let index = values.length - 1; index > 0; index--) {
      const previous = values[index - 1]
      current = toLong(values[index] - (toLong(toLong(current ^ sum) + toLong(previous ^ key[Number((bigint(index) & three) ^ keyIndex)])) ^ toLong(toLong(toLong(previous >> five) ^ toLong(current << two)) + toLong(toLong(current >> three) ^ toLong(previous << four)))))
      values[index] = current
    }
    const last = values[values.length - 1]
    current = toLong(values[0] - (toLong(toLong(key[Number(keyIndex)] ^ last) + toLong(current ^ sum)) ^ toLong(toLong(last >> five ^ current << two) + toLong(current >> three ^ last << four))))
    values[0] = current
    sum = toLong(sum - delta)
  }

  return values.map(value => {
    const buffer = Buffer.alloc(8)
    let remaining = value
    for (let index = 0; index < 8; index++) {
      buffer[index] = Number(remaining & byteMask)
      remaining >>= eight
    }
    return buffer.toString('utf16le')
  }).join('')
}

async function fetchKuwoLyric(status: LyricRequestStatus, songmid: string): Promise<NativeLyricResult | null> {
  try {
    const timed = await fetchKuwoEncryptedLyric(status, songmid)
    if (timed) return timed
  } catch (error) {
    status.failed = true
    logger.debug('[lyrics] Kuwo LRCX unavailable', error)
  }
  const response = await fetchWithTimeout(status,
    `https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(songmid)}`,
    { headers: { 'User-Agent': 'Mozilla/5.0' } },
  )
  const lyric = response ? parseKuwoLyricsPayload(await response.json()) : null
  return lyric ? { lyric, tlyric: null } : null
}

function buildKuwoEncryptedLyricParam(songmid: string): string {
  const plain = `user=12345,web,web,web&requester=localhost&req=1&rid=MUSIC_${songmid}&lrcx=1`
  const source = Buffer.from(plain)
  const key = Buffer.from('yeelion')
  const encoded = Buffer.alloc(source.length)
  for (let index = 0; index < source.length; index++) {
    encoded[index] = source[index] ^ key[index % key.length]
  }
  return encoded.toString('base64')
}

/** 酷我有两种双语排布：译文跟随同时间原文，或借用下一句的时间并排在它之前。 */
export function parseKuwoLrcx(decoded: string): NativeLyricResult | null {
  const { lines, offset } = parseLrcTrack(decoded)
  if (!lines.length) return null
  const keyTag = decoded.match(/\[kuwo:([0-7]+)\]/i)
  // 缺少密钥标签时，带负数的行仍使用默认系数，同一首歌内不能逐字切换编码方式。
  const encoded = !!keyTag || /<(?:-\d+,|\d+,-)/.test(decoded)
  const factor = keyTag ? parseInt(keyTag[1], 8) : 11
  const scale = Math.trunc(factor / 10)
  const lengthScale = factor % 10
  const tags = /<(-?\d+),(-?\d+)(?:,-?\d+)?>/g
  const marked = (text: string) => /<-?\d+,-?\d+(?:,-?\d+)?>/.test(text)
  const main: string[] = []
  const translation: string[] = []
  const timed: string[] = []
  const track = (rows: string[]) => (offset ? `[offset:${offset}]\n` : '') + rows.join('\n')
  let previous = ''
  let previousTranslated = false
  for (let i = 0; i < lines.length;) {
    const first = i
    const time = lines[i].time
    const stamp = `[${formatLrcTimestamp(time)}]`
    while (i < lines.length && lines[i].time === time) i++
    const group = lines.slice(first, i)
    const original = group.findIndex(line => marked(line.text))
    let translated = false
    for (const [index, { text }] of group.entries()) {
      const plain = text.replace(tags, '').trim()
      if (!plain) continue
      if (!marked(text) && original !== -1) {
        // 仅上一句尚无译文时，才允许前置译文借用下一句的时间。
        const borrowed = index < original && previous && !previousTranslated
        translation.push((borrowed ? previous : stamp) + plain)
        if (borrowed) previousTranslated = true
        else translated = true
        continue
      }
      main.push(stamp + plain)
      if (!marked(text) || !scale || !lengthScale) continue
      const words = text.replace(tags, (tag, a, b) => {
        if (!encoded) return tag
        const start = Math.round(Math.abs(Number(a) + Number(b)) / (2 * scale))
        const duration = Math.round(Math.abs(Number(a) - Number(b)) / (2 * lengthScale))
        return `<${start},${duration}>`
      })
      if (/<\d+,[1-9]\d*(?:,\d+)?>/.test(words)) timed.push(stamp + words)
    }
    previous = original >= 0 ? stamp : ''
    previousTranslated = translated
  }
  return main.length ? {
    lyric: track(main), tlyric: translation.length ? track(translation) : null,
    ...(timed.length && { lxlyric: track(timed) }),
  } : null
}

async function decodeKuwoEncryptedLyric(raw: Buffer, status: LyricRequestStatus): Promise<NativeLyricResult | null> {
  const headerEnd = raw.indexOf(Buffer.from('\r\n\r\n'))
  if (!raw.subarray(0, 10).toString('utf8').toLowerCase().startsWith('tp=content') || headerEnd < 0) {
    return null
  }

  try {
    const inflated = await inflateAsync(raw.subarray(headerEnd + 4))
    const encrypted = Buffer.from(inflated.toString('utf8'), 'base64')
    const key = Buffer.from('yeelion')
    for (let index = 0; index < encrypted.length; index++) {
      encrypted[index] ^= key[index % key.length]
    }

    // 渠道数据使用 GB18030；Node 的 TextDecoder 原生支持该编码，无需引入额外依赖。
    const decoded = new TextDecoder('gb18030').decode(encrypted).trim()
    if (!decoded) return null

    return parseKuwoLrcx(decoded)
  } catch (error) {
    status.failed = true
    logger.debug('[lyrics] Kuwo encrypted lyric decode failed', error)
    return null
  }
}

async function fetchKuwoEncryptedLyric(status: LyricRequestStatus, songmid: string): Promise<NativeLyricResult | null> {
  const param = buildKuwoEncryptedLyricParam(songmid)
  const response = await fetchWithTimeout(status, `http://newlyric.kuwo.cn/newlyric.lrc?${param}`, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  })
  if (!response) return null

  return decodeKuwoEncryptedLyric(Buffer.from(await response.arrayBuffer()), status)
}

function decodeQQTrack(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 524288) return ''
  try {
    const raw = /^[\da-f]+$/i.test(value) && value.length % 16 === 0 ? decryptQrc(value) : value
    const content = raw.match(/LyricContent="([\s\S]*?)"\s*\/>/)?.[1] ?? raw
    return decodeHtmlEntities(content).trim()
  } catch (error) {
    logger.debug('[lyrics] QQ QRC decode failed', error)
    return ''
  }
}

async function fetchQQWordLyric(status: LyricRequestStatus, songId: number): Promise<NativeLyricResult | null> {
  const response = await fetchWithTimeout(status, 'https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'POST',
    headers: { Referer: 'https://y.qq.com', 'User-Agent': 'Mozilla/5.0', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      comm: { ct: '19', cv: '1859', uin: '0' },
      req: {
        method: 'GetPlayLyricInfo', module: 'music.musichallSong.PlayLyricInfo',
        param: {
          songID: songId, format: 'json', crypt: 1, ct: 19, cv: 1873, interval: 0, type: -1,
          qrc: 1, qrc_t: 0, lrc_t: 0, trans: 1, trans_t: 0, roma: 0, roma_t: 0,
        },
      },
    }),
  })
  if (!response) return null
  const payload = await response.json()
  const data = payload?.req?.data
  if (payload?.code !== 0 || payload.req?.code !== 0 || !data || Number(data.songID) !== songId) {
    status.failed = true
    return null
  }
  const decoded = decodeQQTrack(data.lyric)
  const timed = parseTimedLyrics(decoded, 'qrc')
  if (!timed?.lxlyric) {
    if (data.lyric && !/\[\d+:\d+/.test(decoded)) status.failed = true
    return null
  }
  const translation = decodeQQTrack(data.trans)
  const tlyric = parseTimedLyrics(translation, 'qrc')?.lyric
    ?? (/\[\d+:\d+/.test(translation) ? translation : null)
  return { ...timed, tlyric }
}

async function fetchQQMusicLyric(status: LyricRequestStatus, musicInfo: MusicInfo): Promise<NativeLyricResult | null> {
  // 逐字接口使用数字 songID，普通歌词接口使用字母数字混合的 songmid。
  const songId = Number(musicInfo.songId)
  if (Number.isSafeInteger(songId) && songId > 0) {
    try {
      const timed = await fetchQQWordLyric(status, songId)
      if (timed) return timed
    } catch (error) {
      status.failed = true
      logger.debug('[lyrics] QQ QRC unavailable', error)
    }
  }
  const songmid = String(musicInfo.songmid)
  const params = new URLSearchParams({ songmid, g_tk: '5381', loginUin: '0', hostUin: '0', format: 'json', inCharset: 'utf8', outCharset: 'utf-8', platform: 'yqq' })
  const response = await fetchWithTimeout(status, `https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?${params}`, {
    headers: { Referer: 'https://y.qq.com/portal/player.html' },
  })
  if (!response) return null
  const payload = await response.json() as { code?: unknown; lyric?: unknown; trans?: unknown }
  if (payload.code !== 0) {
    status.failed = true
    return null
  }
  const lyric = decodeHtmlEntities(decodeBase64(payload.lyric))
  return lyric ? { lyric, tlyric: decodeHtmlEntities(decodeBase64(payload.trans)) || null } : null
}

async function fetchNeteaseLyric(status: LyricRequestStatus, songmid: string): Promise<NativeLyricResult | null> {
  try {
    const body = eapi('/api/song/lyric/v1', {
      id: songmid, cp: false, tv: 0, lv: 0, rv: 0, kv: 0, yv: 0, ytv: 0, yrv: 0,
    })
    const response = await fetchWithTimeout(status, 'https://interface3.music.163.com/eapi/song/lyric/v1', {
      method: 'POST', body: new URLSearchParams(body),
      headers: { Origin: 'https://music.163.com', 'User-Agent': 'Mozilla/5.0' },
    })
    const data = await response?.json()
    if (data?.code != null && data.code !== 200) status.failed = true
    const timed = typeof data?.yrc?.lyric === 'string' ? parseTimedLyrics(data.yrc.lyric, 'yrc') : null
    if (data?.yrc?.lyric && !timed) status.failed = true
    // 同一响应中的 YRC 可能只有部分行。完整文本一致时才使用其高精度行时间。
    const lrc = typeof data?.lrc?.lyric === 'string' ? data.lrc.lyric.trim() : ''
    const original = parseLrcTrack(lrc).lines
    const words = parseLrcTrack(timed?.lyric).lines
    const useTimed = timed && (!lrc || (original.length === words.length &&
      original.every((line, i) => line.text === words[i].text)))
    const lyric = useTimed ? timed.lyric : lrc
    const translation = (useTimed && data?.ytlrc?.lyric) || data?.tlyric?.lyric || data?.ytlrc?.lyric
    if (typeof lyric === 'string' && lyric.trim()) {
      return { ...timed, lyric, tlyric: typeof translation === 'string' ? translation.trim() || null : null }
    }
  } catch (error) {
    status.failed = true
    logger.debug('[lyrics] NetEase YRC unavailable', error)
  }
  const params = new URLSearchParams({ id: songmid, lv: '-1', tv: '-1', rv: '-1', kv: '-1' })
  const response = await fetchWithTimeout(status, `https://music.163.com/api/song/lyric?${params}`, {
    headers: { Referer: 'https://music.163.com/', 'User-Agent': 'Mozilla/5.0' },
  })
  if (!response) return null
  const payload = await response.json() as { lrc?: { lyric?: unknown }; tlyric?: { lyric?: unknown } }
  const lyric = typeof payload.lrc?.lyric === 'string' ? payload.lrc.lyric.trim() : ''
  return lyric ? { lyric, tlyric: typeof payload.tlyric?.lyric === 'string' ? payload.tlyric.lyric.trim() || null : null } : null
}

async function fetchMiguLyric(status: LyricRequestStatus, musicInfo: MusicInfo): Promise<NativeLyricResult | null> {
  const headers = {
    Referer: 'https://app.c.nf.migu.cn/',
    'User-Agent': 'Mozilla/5.0 (Linux; Android 5.1.1; Nexus 6 Build/LYZ28E) AppleWebKit/537.36 Chrome/59.0.3071.115 Mobile Safari/537.36',
    channel: '0146921',
  }
  let timed: NativeLyricResult | null = null
  if (musicInfo.mrcUrl) {
    try {
      const response = await fetchWithTimeout(status, musicInfo.mrcUrl, { headers })
      if (response) timed = parseTimedLyrics(decryptMiguMrc(await response.text()), 'mrc')
      if (!timed) status.failed = true
    } catch (error) {
      status.failed = true
      logger.debug('[lyrics] Migu MRC unavailable', error)
    }
  }
  const lrcResponse = !timed && musicInfo.lrcUrl ? await fetchWithTimeout(status, musicInfo.lrcUrl, { headers }) : null
  const lyric = timed?.lyric || (lrcResponse && (await lrcResponse.text()).trim())
  if (!lyric) return null

  let tlyric: string | null = null
  if (musicInfo.trcUrl) {
    try {
      const response = await fetchWithTimeout(status, musicInfo.trcUrl, { headers })
      if (response) tlyric = (await response.text()).trim() || null
    } catch (error) {
      status.failed = true
      logger.debug('[lyrics] Migu translation unavailable', error)
    }
  }
  return { ...timed, lyric, tlyric }
}

async function fetchKugouLyric(status: LyricRequestStatus, musicInfo: MusicInfo): Promise<NativeLyricResult | null> {
  if (!musicInfo.hash) return null
  const params = new URLSearchParams({
    ver: '1', man: 'yes', client: 'pc', keyword: musicInfo.name, hash: musicInfo.hash,
    timelength: String(parseIntervalSeconds(musicInfo.interval)), lrctxt: '1',
  })
  const headers = {
    'KG-RC': '1',
    'KG-THash': 'expand_search_manager.cpp:852736169:451',
    'User-Agent': 'KuGou2012-9020-ExpandSearchManager',
  }
  const searchResponse = await fetchWithTimeout(status, `https://lyrics.kugou.com/search?${params}`, { headers })
  if (!searchResponse) return null
  const searchPayload = await searchResponse.json() as { candidates?: unknown }
  const candidate = Array.isArray(searchPayload.candidates)
    ? searchPayload.candidates.find((item): item is KugouLyricCandidate => Boolean(item) && typeof item === 'object' && titleMatches(String((item as KugouLyricCandidate).song || ''), musicInfo.name) && artistMatches(String((item as KugouLyricCandidate).singer || ''), musicInfo.singer))
    : undefined
  if (!candidate?.id || !candidate.accesskey) return null

  const downloadParams = new URLSearchParams({ ver: '1', client: 'pc', id: String(candidate.id), accesskey: String(candidate.accesskey), fmt: 'lrc', charset: 'utf8' })
  if (Number(candidate.krctype) === 1 && Number(candidate.contenttype) !== 1) {
    try {
      downloadParams.set('fmt', 'krc')
      const response = await fetchWithTimeout(status, `https://lyrics.kugou.com/download?${downloadParams}`, { headers })
      const payload = await response?.json()
      if (payload?.fmt === 'krc' && typeof payload.content === 'string') {
        const data = Buffer.from(payload.content, 'base64').subarray(4)
        const key = Buffer.from('404761775e3274475136312dced26e69', 'hex')
        for (let i = 0; i < data.length; i++) data[i] ^= key[i % key.length]
        const timed = parseTimedLyrics((await inflateAsync(data, { maxOutputLength: 4_194_304 })).toString(), 'krc')
        if (timed) return timed
      }
      status.failed = true
    } catch (error) {
      status.failed = true
      logger.debug('[lyrics] Kugou KRC unavailable', error)
    }
    downloadParams.set('fmt', 'lrc')
  }
  const downloadResponse = await fetchWithTimeout(status, `https://lyrics.kugou.com/download?${downloadParams}`, { headers })
  if (!downloadResponse) return null
  const payload = await downloadResponse.json() as { fmt?: unknown; content?: unknown }
  if (payload.fmt !== 'lrc') return null
  const lyric = decodeBase64(payload.content)
  return lyric ? { lyric, tlyric: null } : null
}

/**
 * 从歌曲所属平台精确取词。实现参考同级 lxserver：先走音源 ID / hash / 歌词 URL，
 * 不可用时才由调用方回退到自定义音源或第三方标题搜索。
 */
export async function fetchNativeLyric(musicInfo: MusicInfo, status: LyricRequestStatus = { failed: false }): Promise<NativeLyricResult | null> {
  try {
    let result: NativeLyricResult | null = null
    switch (musicInfo.source) {
      case 'kw':
        if (/^\d+$/.test(String(musicInfo.songmid))) result = await fetchKuwoLyric(status, String(musicInfo.songmid))
        break
      case 'tx':
        result = await fetchQQMusicLyric(status, musicInfo)
        break
      case 'wy':
        if (/^\d+$/.test(String(musicInfo.songmid))) result = await fetchNeteaseLyric(status, String(musicInfo.songmid))
        break
      case 'mg':
        result = await fetchMiguLyric(status, musicInfo)
        break
      case 'kg':
        result = await fetchKugouLyric(status, musicInfo)
        break
    }
    if (result) logger.info('[lyrics] fetched precise source lyric', { source: musicInfo.source, songId: musicInfo.songmid, lineCount: result.lyric.split('\n').length })
    return result
  } catch (error) {
    status.failed = true
    logger.debug('[lyrics] native lyric request failed', { source: musicInfo.source, songId: musicInfo.songmid, error })
    return null
  }
}
