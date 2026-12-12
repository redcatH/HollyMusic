import { NextRequest } from 'next/server'
import crypto from 'crypto'
import type { LoginData } from '@/lib/contracts'
import { createSuccessResponse, createErrorResponse, ErrorCodes } from '@/lib/api-response'
import { createSessionCookies } from '@/lib/services/auth'
import { startDevice } from '@/lib/services/device-session'
import { logger } from '@/lib/logger'
import { PrismaClient } from '@/lib/generated/prisma'
import { updateLastLoginByUsername, updateLastSeenByUsername, getClientIp, getUa } from '@/lib/user'
import { checkLoginRate, recordLoginFailure, resetLoginRate, buildRateLimitKeys } from '@/lib/server/login-rate-limit'

const prisma = new PrismaClient()

/** 恒定时间字符串比较，防时序攻击 */
function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ab.length !== bb.length) return false
  try {
    return crypto.timingSafeEqual(ab, bb)
  } catch {
    return false
  }
}

export async function login(request: NextRequest, mode: 'web' | 'device') {
  try {
    if (mode === 'device' && request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      return createErrorResponse(ErrorCodes.INVALID_PARAMS, '请求格式必须为 JSON', 415)
    }
    const clientIp = getClientIp(request) || null
    const body = await request.json().catch(() => ({}))
    const username = typeof body?.username === 'string' ? body.username.trim() : ''
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!username || !password) {
      return createErrorResponse(ErrorCodes.INVALID_PARAMS, '用户名和密码不能为空', 400)
    }

    // 限速双维度 key：
    // - ip:<ip>：仅 TRUST_PROXY=true 时有意义（直连时 IP 头不可信则跳过该维度）
    // - user:<username>：爆破必然针对特定用户名，不受 IP 伪造影响
    const keys = buildRateLimitKeys(clientIp, username)

    // 1. 限速检查：任一维度锁定中 → 拒绝
    for (const key of keys) {
      const rateCheck = checkLoginRate(key)
      if (!rateCheck.allowed) {
        return createErrorResponse(
          ErrorCodes.INVALID_PARAMS,
          `登录尝试过于频繁，请 ${rateCheck.retryAfterSec} 秒后再试`,
          429,
        )
      }
    }

    const user = await prisma.user.findUnique({ where: { username } })

    // 无论用户是否存在，都返回相同的错误信息，避免用户名枚举；
    // 用户不存在时也执行一次 dummy 比较，统一耗时
    const storedSecret = user?.subsonicSecret ?? ''
    const ok = user && storedSecret
      ? safeEqual(storedSecret, password)
      : safeEqual('x'.repeat(32), 'y'.repeat(32))

    if (!user || !storedSecret || !ok) {
      // 记录失败，达阈值则锁定对应维度
      let locked = false
      for (const key of keys) {
        if (!recordLoginFailure(key).allowed) locked = true
      }
      if (locked) {
        return createErrorResponse(
          ErrorCodes.INVALID_PARAMS,
          '登录失败次数过多，账号已锁定，请稍后再试',
          429,
        )
      }
      return createErrorResponse(ErrorCodes.INVALID_PARAMS, '用户名或密码错误', 401)
    }

    const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim() : ''
    if (mode === 'device' && (!deviceName || deviceName.length > 80 || /\p{Cc}/u.test(deviceName))) {
      return createErrorResponse(ErrorCodes.INVALID_PARAMS, '设备名称需为 1 至 80 个字符', 400)
    }
    // 2. 登录成功：清空所有维度的失败计数
    for (const key of keys) resetLoginRate(key)

    // best-effort 记录登录活动：lastLogin + 最近活跃(IP/UA)，登录即在线
    try { await updateLastLoginByUsername(username) } catch {}
    try { await updateLastSeenByUsername(username, clientIp, getUa(request)) } catch {}

    logger.info(`[auth/login] 用户登录成功: ${username}`)
    const profile: LoginData = { user: { username, mustChangePassword: !!user.mustChangePassword } }
    if (mode === 'device') {
      const tokens = await startDevice(user.id, user.sessionVersion, deviceName)
      return createSuccessResponse({ ...profile, ...tokens })
    }
    const res = createSuccessResponse(profile)
    for (const c of createSessionCookies(username, user.sessionVersion)) res.cookies.set(c.name, c.value, c)
    return res
  } catch (err) {
    logger.error('[api/auth/login] error:', err)
    return createErrorResponse(ErrorCodes.INTERNAL_ERROR, '登录失败', 500)
  }
}
