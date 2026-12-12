import type { NextRequest } from 'next/server'
import { withDevice } from '@/lib/server/device-route'
import { revokeDevice } from '@/lib/services/device-session'

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  return withDevice(request, async ({ user }) => {
    await revokeDevice(user.id, (await context.params).id)
    return { ok: true }
  })
}
