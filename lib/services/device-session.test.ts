import { afterEach, expect, it, vi } from 'vitest'
import { startDevice, verifyAccess } from './device-session'

const lookup = vi.hoisted(() => vi.fn())
vi.mock('@/lib/services/auth', () => ({ getAuthSecret: () => 'a'.repeat(64) }))
vi.mock('@/lib/db', () => ({
  prisma: {
    $transaction: (run: (tx: unknown) => unknown) => run({
      deviceSession: {
        deleteMany: vi.fn(),
        create: ({ data }: { data: object }) => ({ ...data, id: 'device' }),
      },
    }),
    deviceSession: { findUnique: lookup },
  },
}))

afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

it('访问凭证在第 900 秒到期，失效和被篡改的凭证不会查询数据库', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const start = Date.UTC(2026, 0, 1)
  vi.setSystemTime(start)
  lookup.mockResolvedValue({
    id: 'device', userId: 7, sessionVersion: 3, expiresAt: new Date(start + 3600000),
    user: { id: 7, username: 'listener', sessionVersion: 3, mustChangePassword: false },
  })
  const tokens = await startDevice(7, 3, 'phone')
  const header = 'Bearer ' + tokens.accessToken
  expect(await verifyAccess(header + 'fake')).toBeNull()
  expect(await verifyAccess('Bearer ' + tokens.refreshToken)).toBeNull()
  vi.setSystemTime(start + 899000)
  expect(await verifyAccess(header)).toMatchObject({ deviceId: 'device' })
  vi.setSystemTime(start + 900000)
  expect(await verifyAccess(header)).toBeNull()
  expect(lookup).toHaveBeenCalledTimes(1)
})
