import type { MusicInfo, QualityInfo, SearchResult } from '../../contracts/music.ts'
import request from '../../music-core/dist/request.js'
import { decodeName, formatPlayTime, formatSingerName, formatSize, pagination } from './common.ts'

interface KugouSong {
  Audioid: string | number
  MixSongID?: string | number
  FileHash: string
  FileSize: number
  HQFileSize: number
  HQFileHash?: string
  SQFileSize: number
  SQFileHash?: string
  ResFileSize: number
  ResFileHash?: string
  Grp?: KugouSong[]
  Singers?: { name: string }[]
  SingerName?: string
  OriSongName?: string
  SongName: string
  Suffix?: string
  AlbumID?: string
  AlbumName?: string
  Duration: number
}

type ResponseBody = { error_code: number; data?: { total: number; lists: KugouSong[] } }

export const kg = {
  async search(keyword: string, page = 1, limit = 30, retryNum = 0): Promise<SearchResult> {
    if (retryNum >= 3) {
      throw new Error('搜索失败: 已达到最大重试次数')
    }

    // 与 LX 的 AndroidFilter 参数保持一致，保留 MixSongID 供专辑内歌曲匹配。
    const url = `https://songsearch.kugou.com/song_search_v2?platform=AndroidFilter&iscorrection=1&keyword=${encodeURIComponent(keyword)}&hifiquality=0&pagesize=${limit}&PrivilegeFilter=0&page=${page}`

    const result = await request.simpleFetch(url, {
      method: 'get',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    }) as ResponseBody | null

    if (!result || result.error_code !== 0 || !Array.isArray(result.data?.lists)) {
      return this.search(keyword, page, limit, retryNum + 1)
    }

    const rawList: KugouSong[] = result.data.lists || []
    const list: MusicInfo[] = []
    const ids = new Set()

    for (const item of rawList) {
      // 主条目
      const key = item.Audioid + item.FileHash
      if (!ids.has(key)) {
        ids.add(key)
        list.push(this.formatItem(item))
      }

      // 分组条目（修复原项目的 bug：应该用 childItem 而不是 item）
      if (item.Grp && Array.isArray(item.Grp)) {
        for (const childItem of item.Grp) {
          const childKey = childItem.Audioid + childItem.FileHash
          if (!ids.has(childKey)) {
            ids.add(childKey)
            list.push(this.formatItem(childItem))
          }
        }
      }
    }

    const total = result.data.total || 0
    const allPage = Math.ceil(total / limit)

    return {
      list,
      total,
      page,
      allPage,
      limit,
      source: 'kg',
      ...pagination(total, page, limit, rawList.length),
    }
  },

  formatItem(item: KugouSong): MusicInfo {
    const types: QualityInfo[] = []
    const _types: MusicInfo['_types'] = {}

    if (item.FileSize !== 0) {
      const size = formatSize(item.FileSize)
      types.push({ type: '128k', size, hash: item.FileHash })
      _types['128k'] = { size, hash: item.FileHash }
    }
    if (item.HQFileSize !== 0) {
      const size = formatSize(item.HQFileSize)
      types.push({ type: '320k', size, hash: item.HQFileHash })
      _types['320k'] = { size, hash: item.HQFileHash }
    }
    if (item.SQFileSize !== 0) {
      const size = formatSize(item.SQFileSize)
      types.push({ type: 'flac', size, hash: item.SQFileHash })
      _types.flac = { size, hash: item.SQFileHash }
    }
    if (item.ResFileSize !== 0) {
      const size = formatSize(item.ResFileSize)
      types.push({ type: 'flac24bit', size, hash: item.ResFileHash })
      _types.flac24bit = { size, hash: item.ResFileHash }
    }

    const singerName = item.Singers
      ? formatSingerName(item.Singers)
      : item.SingerName || ''

    return {
      name: decodeName(item.OriSongName ? `${item.OriSongName}${item.Suffix ? ` ${item.Suffix}` : ''}` : item.SongName),
      singer: decodeName(singerName),
      source: 'kg',
      songmid: item.Audioid,
      albumAudioId: item.MixSongID,
      hash: item.FileHash,
      albumId: item.AlbumID,
      albumName: decodeName(item.AlbumName),
      interval: formatPlayTime(item.Duration),
      img: null,
      types,
      _types,
      typeUrl: {},
    }
  },
}
