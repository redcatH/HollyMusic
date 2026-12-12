import type { MusicInfo, QualityInfo, SearchResult } from '../../contracts/music.ts'
import { qqExtendedQualities } from '../../platform-qualities.ts'
import { formatPlayTime, formatSingerName, formatSize, pagination } from './common.ts'
import { searchTx } from './qq-request.ts'

export const tx = {
  async search(keyword: string, page = 1, limit = 30): Promise<SearchResult> {
    const result = await searchTx(keyword, page, limit)
    const rawList = result.body.song?.list ?? result.body.item_song ?? []
    const list: MusicInfo[] = []

    for (const item of rawList) {
      if (!item.file?.media_mid) continue

      const types: QualityInfo[] = []
      const _types: MusicInfo['_types'] = {}
      const file = item.file

      if (file.size_128mp3 > 0) {
        const size = formatSize(file.size_128mp3)
        types.push({ type: '128k', size })
        _types['128k'] = { size }
      }
      if (file.size_320mp3 > 0) {
        const size = formatSize(file.size_320mp3)
        types.push({ type: '320k', size })
        _types['320k'] = { size }
      }
      if (file.size_flac > 0) {
        const size = formatSize(file.size_flac)
        types.push({ type: 'flac', size })
        _types.flac = { size }
      }
      if (file.size_hires > 0) {
        const size = formatSize(file.size_hires)
        types.push({ type: 'flac24bit', size, sizeBytes: file.size_hires })
        _types.flac24bit = { size, sizeBytes: file.size_hires }
      }
      for (const quality of qqExtendedQualities(file.size_new)) {
        types.push(quality)
        _types[quality.type] = quality
      }

      const albumName = item.album?.name || ''
      const albumId = item.album?.mid || ''
      const albumMid = item.album?.mid || ''

      list.push({
        name: item.title || (item.name || '') + (item.title_extra || ''),
        singer: formatSingerName(item.singer),
        source: 'tx',
        songmid: item.mid,
        songId: item.id,
        strMediaMid: file.media_mid,
        albumId,
        albumMid,
        albumName,
        interval: formatPlayTime(item.interval),
        img: null,
        types,
        _types,
        typeUrl: {},
      })
    }

    const total = Number(result.meta?.sum ?? result.meta?.estimate_sum) || 0
    const allPage = Math.ceil(total / limit)

    return {
      list,
      total,
      page,
      allPage,
      limit,
      source: 'tx',
      ...pagination(total, page, limit, rawList.length),
    }
  },
}
