/**
 * 音乐播放器类型定义
 */

export type {
  ApiError, ApiResponse, MusicInfo, QualityInfo, QualityType, SearchResult, Song, SourceType,
} from '@/lib/contracts'

// 音源配置
export interface SourceConfig {
  /** Idempotency marker for an explicitly confirmed candidate import. */
  importId?: string
  path: string
  enabled: boolean
  priority: number
  timeout?: number
  name?: string
  description?: string
  pt?: string[] // 该音源支持的平台列表，用于驱动搜索平台
  /** 订阅脚本的在线地址；存在时可在音源管理中手动拉取更新。 */
  subscription?: {
    url: string
    updatedAt: string
  }
}

// 音源配置文件
export interface MusicSourcesConfig {
  sources: SourceConfig[]
}

// 缓存条目
export interface CacheEntry<T = unknown> {
  data: T
  expireAt: number
}

// 健康状态
export interface HealthStatus {
  source: string
  name: string
  enabled: boolean
  initialized: boolean
  initTime?: number
  supportedSources: string[]
  supportedActions: Record<string, string[]>
  supportedQualities: Record<string, string[]>
  error?: string
}

// 音源信息（来自自定义源脚本）
export interface SourceInfo {
  sources: Record<string, {
    type: string
    actions: string[]
    qualitys: string[]
  }>
}

// LX Environment Simulator 实例配置
export interface LXSimulatorConfig {
  scriptPath: string
  priority: number
  timeout?: number
  name?: string
  description?: string
}
