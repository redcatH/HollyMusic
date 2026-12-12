import type { NextRequest } from 'next/server'
import { login } from '@/lib/server/login'

export async function POST(request: NextRequest) {
  return login(request, 'web')
}
