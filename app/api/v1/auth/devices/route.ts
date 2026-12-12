import type { NextRequest } from 'next/server'
import { withDevice } from '@/lib/server/device-route'
import { listDevices } from '@/lib/services/device-session'

export async function GET(request: NextRequest) {
  return withDevice(request, async ({ user, deviceId }) => ({ list: await listDevices(user.id, deviceId) }))
}
