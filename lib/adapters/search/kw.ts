import type { MusicInfo, QualityInfo, SearchResult } from '../../contracts/music.ts'
import request from '../../music-core/dist/request.js'
import { decodeName, formatPlayTime, pagination } from './common.ts'

interface KuwoSong {
  MUSICRID: string
  N_MINFO?: string
  DURATION: string
  SONGNAME: string
  ARTIST: string
  ALBUMID?: string
  ALBUM?: string
}

type ResponseBody = { TOTAL: string; SHOW: string; abslist?: KuwoSong[] }

export const kw = {
  async search(keyword: string, page = 1, limit = 30, retryNum = 0): Promise<SearchResult> {
    if (retryNum > 2) {
      throw new Error('搜索失败: 已达到最大重试次数')
    }

    const url = `http://search.kuwo.cn/r.s?client=kt&all=${encodeURIComponent(keyword)}&pn=${page - 1}&rn=${limit}&uid=794762570&ver=kwplayer_ar_9.2.2.1&vipver=1&show_copyright_off=1&newver=1&ft=music&cluster=0&strategy=2012&encoding=utf8&rformat=json&vermerge=1&mobi=1&issubtitle=1`

    const result = await request.simpleFetch(url, {
      method: 'get',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    }) as ResponseBody | null
    // 如果 TOTAL 不为 '0' 但 SHOW 为 '0'，说明需要重试
    if (!result || (result.TOTAL !== '0' && result.SHOW === '0')) {
      return this.search(keyword, page, limit, retryNum + 1)
    }

    const list: MusicInfo[] = []
    const abslist: KuwoSong[] = result.abslist || []

    for (const item of abslist) {
      const songId = item.MUSICRID.replace('MUSIC_', '')

      // 解析音质信息
      const types: QualityInfo[] = []
      const _types: MusicInfo['_types'] = {}

      if (item.N_MINFO) {
        const regExp = /level:(\w+),bitrate:(\d+),format:(\w+),size:([\w.]+)/
        const infoArr = item.N_MINFO.split(';')

        for (const info of infoArr) {
          const match = info.match(regExp)
          if (match) {
            const [,, bitrate,, size] = match
            switch (bitrate) {
              case '4000':
                types.push({ type: 'flac24bit', size })
                _types.flac24bit = { size: size.toUpperCase() }
                break
              case '2000':
                types.push({ type: 'flac', size })
                _types.flac = { size: size.toUpperCase() }
                break
              case '320':
                types.push({ type: '320k', size })
                _types['320k'] = { size: size.toUpperCase() }
                break
              case '128':
                types.push({ type: '128k', size })
                _types['128k'] = { size: size.toUpperCase() }
                break
            }
          }
        }
      }
      types.reverse()

      const duration = parseInt(item.DURATION) || 0

      list.push({
        name: decodeName(item.SONGNAME),
        singer: decodeName(item.ARTIST),
        source: 'kw',
        songmid: songId,
        albumId: decodeName(item.ALBUMID || ''),
        albumName: item.ALBUM ? decodeName(item.ALBUM) : '',
        interval: formatPlayTime(duration),
        img: null,
        types,
        _types,
        typeUrl: {},
      })
    }

    // 空结果与上游异常分开，正常结束不重复请求。
    if (list.length === 0 && Number(result.TOTAL) > (page - 1) * limit && retryNum < 2) {
      return this.search(keyword, page, limit, retryNum + 1)
    }

    const total = parseInt(result.TOTAL) || 0
    const allPage = Math.ceil(total / limit)

    return {
      list,
      total,
      page,
      allPage,
      limit,
      source: 'kw',
      ...pagination(total, page, limit, abslist.length),
    }
  },
}
