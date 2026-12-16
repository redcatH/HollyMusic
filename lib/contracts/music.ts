// 音质类型
export type QualityType = '128k' | '320k' | 'flac' | 'flac24bit' | 'master' | 'atmos' | 'atmos_plus'

// 音源类型
export type SourceType = string

// 音质信息
export interface QualityInfo {
  type: QualityType
  size: string | null
  sizeBytes?: number
  hash?: string
}

// 音乐信息
export interface MusicInfo {
  name: string
  singer: string
  source: SourceType
  songmid: string | number
  albumId?: string | number
  albumName?: string
  interval: string
  img?: string | null
  catalogCover?: boolean
  types: QualityInfo[]
  _types: Partial<Record<QualityType, Partial<QualityInfo>>>
  typeUrl: Record<string, string>
  // 特定音源的额外字段
  hash?: string // kg
  albumAudioId?: string | number // kg：专辑内歌曲标识，独立于 songmid
  copyrightId?: string // mg
  songId?: string | number // tx, wy
  strMediaMid?: string // tx
  albumMid?: string // tx
  lrc?: string | null // wy
  lrcUrl?: string // mg
  mrcUrl?: string // mg
  trcUrl?: string // mg
}

// 带对外唯一 id 的歌曲（前端通用类型）
// uid = `${source}-${存储songmid}`，用于封面/歌词/收藏/历史等所有按歌曲索引的场景
// 注意：MusicInfo 自带的 songId 字段是 tx/wy 的原始音源 id，不可作为对外 id，故新增 uid
export interface Song extends MusicInfo {
  uid: string
}

// 搜索结果
export interface SearchResult {
  list: MusicInfo[]
  total: number
  page: number
  allPage: number
  limit: number
  source: SourceType
  hasMore: boolean
  nextPage: number | null
}

export interface SearchResultData extends Omit<SearchResult, 'list'> {
  list: Song[]
  nextCursor?: string
  totalKnown?: boolean
}

export interface LyricsData {
  songId: string
  lyric: string | null
  tlyric: string | null
  /** LX 逐字歌词，字起点相对行首，单位毫秒 */
  lxlyric?: string
  hasLyric: boolean
}

export interface TrackData {
  uid: string
  musicInfo: MusicInfo
}

export type TrackQualities = Record<string, QualityInfo[]>
