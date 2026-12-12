import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { prisma } from '@/lib/db'
import type { DeviceSession } from '@/lib/generated/prisma'
import type { DeviceTokens } from '@/lib/contracts'
import { getAuthSecret } from './auth'

const ISSUER = 'holly-music'
const AUDIENCE = 'holly-listener'
const ACCESS_SECONDS = 15 * 60
const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const userFields = { id: true, username: true, sessionVersion: true, mustChangePassword: true } as const

function key(purpose: 'access' | 'refresh') {
  return createHmac('sha256', getAuthSecret()).update('holly:device:v1:' + purpose).digest()
}

function digest(token: string) {
  return createHmac('sha256', key('refresh')).update(token).digest('hex')
}

async function issue(session: DeviceSession, refreshToken: string): Promise<DeviceTokens> {
  const now = Math.floor(Date.now() / 1000)
  const exp = Math.min(now + ACCESS_SECONDS, Math.floor(session.expiresAt.getTime() / 1000))
  const accessToken = await new SignJWT({ sid: session.id, sv: session.sessionVersion })
    .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt' })
    .setIssuer(ISSUER).setAudience(AUDIENCE).setSubject(String(session.userId))
    .setJti(randomUUID()).setIssuedAt(now).setExpirationTime(exp).sign(key('access'))
  return {
    tokenType: 'Bearer', accessToken, expiresIn: exp - now, refreshToken,
    refreshExpiresAt: session.expiresAt.toISOString(), deviceId: session.id,
  }
}

export async function startDevice(userId: number, sessionVersion: number, name: string) {
  const refreshToken = randomBytes(32).toString('base64url')
  const now = Date.now()
  const device = await prisma.$transaction(async tx => {
    await tx.deviceSession.deleteMany({ where: { OR: [
      { expiresAt: { lte: new Date(now) } }, { userId, sessionVersion: { lt: sessionVersion } },
    ] } })
    return tx.deviceSession.create({ data: {
      userId, sessionVersion, name, expiresAt: new Date(now + SESSION_MS),
      tokens: { create: { digest: digest(refreshToken) } },
    } })
  })
  return issue(device, refreshToken)
}

export async function verifyAccess(header: string) {
  const token = /^Bearer ([\w.-]{1,2048})$/i.exec(header)?.[1]
  if (!token) return null
  const secret = key('access')
  const verified = await jwtVerify(token, secret, {
    algorithms: ['HS256'], typ: 'at+jwt', issuer: ISSUER, audience: AUDIENCE,
    requiredClaims: ['exp', 'sub', 'iat', 'jti', 'sid', 'sv'], maxTokenAge: ACCESS_SECONDS,
  }).catch(() => null)
  if (!verified || typeof verified.payload.sid !== 'string') return null
  const { sid, sv, sub } = verified.payload
  const session = await prisma.deviceSession.findUnique({
    where: { id: sid }, include: { user: { select: userFields } },
  })
  if (!session || String(session.userId) !== sub || session.sessionVersion !== sv ||
      session.user.sessionVersion !== sv || session.expiresAt.getTime() <= Date.now()) return null
  return { deviceId: session.id, user: session.user }
}

export async function rotateDevice(token: string): Promise<DeviceTokens | null> {
  if (!/^[\w-]{43}$/.test(token)) return null
  const hash = digest(token)
  const next = randomBytes(32).toString('base64url')
  const session = await prisma.$transaction(async tx => {
    // 首条语句即原子认领，避免并发刷新同时签发两对凭证。重放撤销整个设备。
    const claimed = await tx.deviceRefresh.updateMany({ where: { digest: hash, used: false }, data: { used: true } })
    const record = await tx.deviceRefresh.findUnique({
      where: { digest: hash },
      include: { session: { include: { user: { select: { sessionVersion: true } } } } },
    })
    if (!record) return null
    const { session: current } = record
    if (!claimed.count || current.sessionVersion !== current.user.sessionVersion ||
        current.expiresAt.getTime() <= Date.now() + 1000) {
      await tx.deviceSession.delete({ where: { id: current.id } })
      return null
    }
    return tx.deviceSession.update({ where: { id: current.id }, data: {
      refreshedAt: new Date(), tokens: { create: { digest: digest(next) } },
    } })
  })
  return session ? issue(session, next) : null
}

export async function listDevices(userId: number, current: string) {
  const rows = await prisma.deviceSession.findMany({
    where: { userId, expiresAt: { gt: new Date() }, user: { devices: { some: { id: current } } } },
    select: { id: true, name: true, createdAt: true, refreshedAt: true, expiresAt: true, sessionVersion: true },
    orderBy: { refreshedAt: 'desc' },
  })
  const version = rows.find(row => row.id === current)?.sessionVersion
  return rows.filter(row => row.sessionVersion === version).map(row => ({
    id: row.id, name: row.name, current: row.id === current, createdAt: row.createdAt.toISOString(),
    refreshedAt: row.refreshedAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
  }))
}

export async function revokeDevice(userId: number, id: string) {
  return prisma.deviceSession.deleteMany({ where: { userId, id } })
}

export async function revokeAllDevices(userId: number) {
  await prisma.deviceSession.deleteMany({ where: { userId } })
}
