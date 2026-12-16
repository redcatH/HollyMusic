import type { MusicInfo, QualityInfo, SearchResult } from '../../contracts/music.ts'
import request from '../../music-core/dist/request.js'
import { neteaseExtendedQualities } from '../../platform-qualities.ts'
import { eapi } from '../../music-core/dist/wy-eapi.js'
import { formatPlayTime, formatSize, getSearchPageSize, pagination } from './common.ts'

type AudioSize = { size: number }
interface NeteaseSong {
  id: number
  name: string
  ar?: { name: string }[]
  al?: { name?: string; id?: number; picUrl?: string }
  dt?: number
  privilege?: { maxBrLevel?: string; maxbr?: number }
  hr?: AudioSize
  sq?: AudioSize
  h?: AudioSize
  l?: AudioSize
  je?: AudioSize
  jm?: AudioSize
  db?: AudioSize
}

type ResponseBody = { code: number; data?: { totalCount: number; hasMore?: boolean; resources?: { baseInfo?: { simpleSongData?: NeteaseSong } }[] } }

export const wy = {
  async search(keyword: string, page = 1, limit = 30, retryNum = 0): Promise<SearchResult> {
    limit = getSearchPageSize('wy', limit)
    if (retryNum >= 3) {
      throw new Error('搜索失败: 已达到最大重试次数')
    }

    // 参考 src/renderer/utils/musicSdk/wy/musicSearch.js
    const apiPath = '/api/search/song/list/page'
    const body = {
      keyword,
      needCorrect: '1',
      channel: 'typing',
      scene: 'normal',
      limit,
      total: page === 1,
      offset: limit * (page - 1),
    }

    const formObj = eapi(apiPath, body)
    const formStr = new URLSearchParams(formObj).toString()

    const result = await request.simpleFetch('https://interface.music.163.com/eapi/batch', {
      method: 'post',
      body: formStr,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Origin': 'https://music.163.com',
        'Referer': 'https://music.163.com/',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    }) as ResponseBody | null

    if (!result || result.code !== 200 || !result.data || !Array.isArray(result.data.resources ?? [])) {
      return this.search(keyword, page, limit, retryNum + 1)
    }

    const rawList: { baseInfo?: { simpleSongData?: NeteaseSong } }[] = result.data.resources || []
    if (!rawList.length && Number(result.data.totalCount) > limit * (page - 1)) {
      return this.search(keyword, page, limit, retryNum + 1)
    }
    const list: MusicInfo[] = []

    for (const resource of rawList) {
      const item = resource.baseInfo?.simpleSongData
      if (!item?.id || !item.name) throw new Error('网易搜索响应缺少歌曲信息')
      const types: QualityInfo[] = []
      const _types: MusicInfo['_types'] = {}

      // 依据 privilege 与各档音质对象(hr/sq/h/l)生成类型，参考 renderer 逻辑
      for (const quality of neteaseExtendedQualities(item)) {
        types.push(quality)
        _types[quality.type] = quality
      }
      if (!_types.flac24bit && item.privilege?.maxBrLevel === 'hires') {
        const size = item.hr ? formatSize(item.hr.size) : null
        types.push({ type: 'flac24bit', size })
        _types.flac24bit = { size }
      }

      const bitrate = item.privilege?.maxbr
      if (bitrate === 999000) {
        const size = item.sq ? formatSize(item.sq.size) : null
        types.push({ type: 'flac', size })
        _types.flac = { size }
      }
      if (bitrate === 999000 || bitrate === 320000) {
        const size = item.h ? formatSize(item.h.size) : null
        types.push({ type: '320k', size })
        _types['320k'] = { size }
      }
      if (bitrate === 999000 || bitrate === 320000 || bitrate === 192000 || bitrate === 128000) {
        const size = item.l ? formatSize(item.l.size) : null
        types.push({ type: '128k', size })
        _types['128k'] = { size }
      }

      // 反转与 renderer 一致
      if (types.length) types.reverse()

      const singers = Array.isArray(item.ar) ? item.ar.map(s => s.name).filter(Boolean).join('、') : ''
      const album = item.al || {}

      list.push({
        singer: singers,
        name: item.name,
        albumName: album.name || '',
        albumId: album.id,
        source: 'wy',
        interval: formatPlayTime((item.dt || 0) / 1000),
        songmid: String(item.id),
        img: album.picUrl || null,
        lrc: null,
        types,
        _types,
        typeUrl: {},
      })
    }

    const total = Number(result.data.totalCount) || 0
    const allPage = Math.ceil(total / limit)

    return {
      list,
      total,
      page,
      allPage,
      limit,
      source: 'wy',
      ...pagination(total, page, limit, rawList.length,
        typeof result.data.hasMore === 'boolean' ? result.data.hasMore : page * limit < total),
    }
  },
}
