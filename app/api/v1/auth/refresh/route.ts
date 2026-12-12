import type { NextRequest } from 'next/server'
import { createErrorResponse, createSuccessResponse } from '@/lib/api-response'
import { privateResponse, unauthorized } from '@/lib/server/device-route'
import { rotateDevice } from '@/lib/services/device-session'

export async function POST(request: NextRequest) {
  return privateResponse(async () => {
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      return createErrorResponse('INVALID_PARAMS', '请求格式必须为 JSON', 415)
    }
    const body = await request.json().catch(() => null)
    const pair = typeof body?.refreshToken === 'string' ? await rotateDevice(body.refreshToken) : null
    return pair ? createSuccessResponse(pair) : unauthorized()
  })
}
