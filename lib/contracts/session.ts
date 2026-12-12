// API 响应
export interface ApiResponse<T = unknown> {
  success: boolean
  data?: T
  error?: ApiError
}

// API 错误
export interface ApiError {
  code: string
  message: string
  details?: unknown
}

export interface MeResponse {
  authenticated: boolean
  username: string | null
  mustChangePassword: boolean
  setupRequired: boolean
  setupRecoveryRequired: boolean
  setupTokenRequired: boolean
}

export interface LoginData {
  user: { username: string; mustChangePassword: boolean }
}

export interface DeviceTokens {
  tokenType: 'Bearer'
  accessToken: string
  expiresIn: number
  refreshToken: string
  refreshExpiresAt: string
  deviceId: string
}

export interface ListenerDevice {
  id: string
  name: string
  current: boolean
  createdAt: string
  refreshedAt: string
  expiresAt: string
}
