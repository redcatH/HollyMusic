import crypto from 'node:crypto'
import type { MusicInfo, QualityInfo, SearchResult } from '../../contracts/music.ts'
import request from '../../music-core/dist/request.js'
import { formatPlayTime, formatSize, pagination } from './common.ts'

interface MiguSong {
  songId: string
  copyrightId: string
  name: string
  singerList?: { name: string }[]
  singerName?: string
  albumId?: string
  album?: string
  duration?: number
  audioFormats?: { formatType: string; asize?: number; isize?: number }[]
  img1?: string
  img2?: string
  img3?: string
  lrcUrl?: string
  mrcurl?: string
  trcUrl?: string
}

function toMD5(str: string) {
  return crypto.createHash('md5').update(String(str)).digest('hex')
}

function createMgSignature(time: string, keyword: string) {
  const deviceId = '963B7AA0D21511ED807EE5846EC87D20'
  const signatureMd5 = '6cdc72a439cef99a3418d2a78aa28c73'
  const sign = toMD5(`${keyword}${signatureMd5}yyapp2d16148780a1dcc7408e06336b98cfd50${deviceId}${time}`)
  return { sign, deviceId }
}

type ResponseBody = { code: string; songResultData?: { totalCount: string; resultList: MiguSong[][] } }

export const mg = {
  async search(keyword: string, page = 1, limit = 30, retryNum = 0): Promise<SearchResult> {
    if (retryNum >= 3) {
      throw new Error('搜索失败: 已达到最大重试次数')
    }

    const time = Date.now().toString()
    const { sign, deviceId } = createMgSignature(time, keyword)

    const url = `https://jadeite.migu.cn/music_search/v3/search/searchAll?` +
      `isCorrect=0&isCopyright=1` +
      `&searchSwitch=%7B%22song%22%3A1%2C%22album%22%3A0%2C%22singer%22%3A0%2C%22tagSong%22%3A1%2C%22mvSong%22%3A0%2C%22bestShow%22%3A1%2C%22songlist%22%3A0%2C%22lyricSong%22%3A0%7D` +
      `&pageSize=${encodeURIComponent(limit)}` +
      `&text=${encodeURIComponent(keyword)}` +
      `&pageNo=${encodeURIComponent(page)}` +
      `&sort=0&sid=USS`

    const result = await request.simpleFetch(url, {
      method: 'get',
      headers: {
        uiVersion: 'A_music_3.6.1',
        deviceId,
        timestamp: time,
        sign,
        channel: '0146921',
        'User-Agent': 'Mozilla/5.0 (Linux; U; Android 11.0.0; zh-cn; MI 11 Build/OPR1.170623.032) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30',
      },
    }) as ResponseBody | null

    if (!result || result.code !== '000000') {
      return this.search(keyword, page, limit, retryNum + 1)
    }

    if (!result.songResultData || !Array.isArray(result.songResultData.resultList)) {
      throw new Error('咪咕搜索响应缺少歌曲列表')
    }
    const songResultData = result.songResultData
    const rawList: MiguSong[][] = songResultData.resultList || []
    const list: MusicInfo[] = []
    const ids = new Set()

    for (const items of rawList) {
      if (!Array.isArray(items)) continue
      for (const item of items) {
        if (!item.songId || !item.copyrightId || ids.has(item.copyrightId)) continue
        ids.add(item.copyrightId)

        const types: QualityInfo[] = []
        const _types: MusicInfo['_types'] = {}
        if (item.audioFormats && Array.isArray(item.audioFormats)) {
          item.audioFormats.forEach(format => {
            const size = formatSize(format.asize ?? format.isize ?? 0)
            switch (format.formatType) {
              case 'PQ':
                types.push({ type: '128k', size })
                _types['128k'] = { size }
                break
              case 'HQ':
                types.push({ type: '320k', size })
                _types['320k'] = { size }
                break
              case 'SQ':
                types.push({ type: 'flac', size })
                _types.flac = { size }
                break
              case 'ZQ':
              case 'ZQ24':
                if (_types.flac24bit && format.formatType !== 'ZQ24') break
                if (_types.flac24bit) types.splice(types.findIndex(info => info.type === 'flac24bit'), 1)
                types.push({ type: 'flac24bit', size })
                _types.flac24bit = { size }
                break
            }
          })
        }

        let img = item.img3 || item.img2 || item.img1 || null
        if (img && !/https?:/.test(img)) img = 'http://d.musicapp.migu.cn' + img

        const singerName = item.singerList && Array.isArray(item.singerList)
          ? item.singerList.map(s => s.name).filter(Boolean).join('、')
          : item.singerName || ''

        list.push({
          name: item.name,
          singer: singerName,
          source: 'mg',
          songmid: item.songId,
          copyrightId: item.copyrightId,
          albumId: item.albumId,
          albumName: item.album || '',
          interval: formatPlayTime(item.duration || 0),
          img,
          lrcUrl: item.lrcUrl,
          mrcUrl: item.mrcurl,
          trcUrl: item.trcUrl,
          types,
          _types,
          typeUrl: {},
        })
      }
    }

    if (rawList.length === 0 && Number(songResultData.totalCount) > (page - 1) * limit && retryNum < 2) {
      return this.search(keyword, page, limit, retryNum + 1)
    }

    const total = parseInt(songResultData.totalCount) || 0
    const allPage = Math.ceil(total / limit)

    return {
      list,
      total,
      page,
      allPage,
      limit,
      source: 'mg',
      ...pagination(total, page, limit, rawList.length),
    }
  },
}
