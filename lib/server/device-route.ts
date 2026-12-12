import type { NextRequest } from 'next/server'
import { createErrorResponse, createSuccessResponse } from '@/lib/api-response'
import { verifyAccess } from '@/lib/services/device-session'
import { logger } from '@/lib/logger'

export function unauthorized() {
  const res = createErrorResponse('UNAUTHORIZED', '设备会话无效或已过期', 401)
  res.headers.set('WWW-Authenticate', 'Bearer')
  return res
}

export async function privateResponse(run: () => Promise<Response>): Promise<Response> {
  let response: Response
  try {
    response = await run()
  } catch (error) {
    logger.error('[device] 会话操作失败', { type: error instanceof Error ? error.name : 'unknown' })
    response = createErrorResponse('UNAVAILABLE', '暂时无法处理设备会话', 503)
  }
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Pragma', 'no-cache')
  return response
}

type Verified = NonNullable<Awaited<ReturnType<typeof verifyAccess>>>

export function withDevice<T>(request: NextRequest, run: (device: Verified) => Promise<T>) {
  return privateResponse(async () => {
    const session = await verifyAccess(request.headers.get('authorization') ?? '')
    return session ? createSuccessResponse(await run(session)) : unauthorized()
  })
}
