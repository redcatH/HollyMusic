import type { NextRequest } from 'next/server'
import { withDevice } from '@/lib/server/device-route'
import { revokeDevice } from '@/lib/services/device-session'

export async function POST(request: NextRequest) {
  return withDevice(request, async ({ user, deviceId }) => {
    await revokeDevice(user.id, deviceId)
    return { ok: true }
  })
}
