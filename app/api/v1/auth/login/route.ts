import type { NextRequest } from 'next/server'
import { privateResponse } from '@/lib/server/device-route'
import { login } from '@/lib/server/login'

export async function POST(request: NextRequest) {
  return privateResponse(() => login(request, 'device'))
}
