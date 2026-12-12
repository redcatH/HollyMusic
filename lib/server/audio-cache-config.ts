import crypto from 'node:crypto'
import path from 'node:path'

// ============================================================================
// 配置
// ============================================================================

export interface AudioServeConfig {
  /** 总开关；false 时退化为流式透传（无磁盘缓存、无 seek） */
  enabled: boolean
  /** 磁盘配额（字节） */
  quotaBytes: number
  /** 缓存根目录（绝对路径） */
  cacheDir: string
}

let cachedConfig: AudioServeConfig | null = null

export function getAudioServeConfig(): AudioServeConfig {
  if (cachedConfig) return cachedConfig

  const quotaGb = readInt('AUDIO_CACHE_QUOTA_GB', 10, 1)
  const dir = process.env.AUDIO_CACHE_DIR?.trim() || path.resolve(process.cwd(), 'data/audio-cache')

  cachedConfig = {
    enabled: readBool('ENABLE_FILE_CACHE', true),
    quotaBytes: quotaGb * 1024 * 1024 * 1024,
    cacheDir: dir,
  }
  return cachedConfig
}

export function readInt(envVar: string, fallback: number, min = 1): number {
  const raw = process.env[envVar]
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fallback
  return Math.max(min, n)
}

function readBool(envVar: string, fallback: boolean): boolean {
  const raw = process.env[envVar]?.toLowerCase().trim()
  if (raw === undefined || raw === '') return fallback
  return raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on'
}

/** 仅供测试重置用 */
export function _resetAudioServeConfigForTest(): void {
  cachedConfig = null
}

// ============================================================================
// 路径解析（两级分片，避免单目录文件过多）
// ============================================================================

/** cacheKey → sha256 hex 字符串 */
function hashKey(cacheKey: string): string {
  return crypto.createHash('sha256').update(cacheKey).digest('hex')
}

/** contentType → 扩展名（默认 .mp3） */
function extFromContentType(contentType: string | null | undefined): string {
  if (!contentType) return '.mp3'
  const ct = contentType.toLowerCase().split(';')[0].trim()
  const map: Record<string, string> = {
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/mp4': '.m4a',
    'audio/flac': '.flac',
    'audio/x-flac': '.flac',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav',
    'audio/aac': '.aac',
    'audio/ogg': '.ogg',
    'audio/webm': '.webm',
  }
  return map[ct] ?? '.mp3'
}

export interface ResolvedPaths {
  /** 缓存根目录（绝对） */
  root: string
  /** 分片子目录（绝对） */
  shardDir: string
  /** 正式文件绝对路径 */
  filePath: string
  /** DB 中存储的相对路径（相对 root） */
  relativeFilePath: string
}

/** 解析 cacheKey 的所有路径（不触碰磁盘）。contentType 可在 fetch 前传 null。 */
export function resolvePaths(cacheKey: string, contentType: string | null): ResolvedPaths {
  const cfg = getAudioServeConfig()
  const hex = hashKey(cacheKey)
  const dir = hex.substring(0, 2)
  const rest = hex.substring(2)
  const ext = extFromContentType(contentType)
  const relative = path.join(dir, rest + ext)
  const base = path.join(cfg.cacheDir, dir, rest)
  return {
    root: cfg.cacheDir,
    shardDir: path.dirname(base),
    filePath: `${base}${ext}`,
    relativeFilePath: relative,
  }
}
