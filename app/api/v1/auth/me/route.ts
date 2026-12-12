import type { NextRequest } from 'next/server'
import { withDevice } from '@/lib/server/device-route'

export async function GET(request: NextRequest) {
  return withDevice(request, async ({ user, deviceId }) => ({
    username: user.username, mustChangePassword: user.mustChangePassword, deviceId,
  }))
}
