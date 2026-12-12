import type { NextRequest } from 'next/server'
import { withDevice } from '@/lib/server/device-route'
import { revokeAllDevices } from '@/lib/services/device-session'

export async function POST(request: NextRequest) {
  return withDevice(request, async ({ user }) => {
    await revokeAllDevices(user.id)
    return { ok: true }
  })
}
