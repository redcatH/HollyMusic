import type { SearchResult } from '../../contracts/music.ts'

export interface SearchProvider {
  search(keyword: string, page?: number, limit?: number): Promise<SearchResult>
}

export function formatPlayTime(seconds: number) {
  if (!seconds || isNaN(seconds)) return '00:00'
  const sec = Math.floor(seconds)
  const min = Math.floor(sec / 60)
  const hour = Math.floor(min / 60)

  if (hour > 0) {
    return `${hour.toString().padStart(2, '0')}:${(min % 60).toString().padStart(2, '0')}:${(sec % 60).toString().padStart(2, '0')}`
  }
  return `${min.toString().padStart(2, '0')}:${(sec % 60).toString().padStart(2, '0')}`
}

/**
 * 格式化文件大小
 * @param {number} bytes - 字节数
 * @returns {string} 格式化后的大小，如 "3.5M"
 */
export function formatSize(bytes: number) {
  if (!bytes || bytes === 0) return '0B'
  const k = 1024
  const sizes = ['B', 'K', 'M', 'G', 'T']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return (bytes / Math.pow(k, i)).toFixed(2) + sizes[i]
}

/**
 * 格式化歌手名称
 * @param {Array} singers - 歌手数组
 * @returns {string} 格式化后的歌手名称，多个歌手用"、"分隔
 */
export function formatSingerName(singers?: Array<string | { name: string }>) {
  if (!Array.isArray(singers)) return ''
  return singers.map(s => typeof s === 'string' ? s : s.name).filter(Boolean).join('、')
}

/**
 * 解码名称（处理特殊字符）
 */
export function decodeName(str?: string) {
  if (!str) return ''
  return str.replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
}

// 有效页大小属于平台协议，不能用展开后的歌曲数推算分页。
export function getSearchPageSize(source: string, limit = 30) {
  return source === 'wy' ? Math.min(limit, 20) : limit
}

export function pagination(total: number, page: number, limit: number, rawCount: number, hasMore = page * limit < total) {
  if (rawCount === 0 && (hasMore || total > (page - 1) * limit)) throw new Error('搜索结果分页不完整，请重试')
  return { hasMore, nextPage: hasMore ? page + 1 : null }
}
