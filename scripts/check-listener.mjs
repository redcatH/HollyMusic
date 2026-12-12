import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { createDeviceClient, createListenerClient } from '../lib/sdk/listener.ts'

const temp = await mkdtemp(path.join(tmpdir(), 'holly-listener-'))
const db = path.join(temp, 'listener.db')
const password = () => randomBytes(32).toString('hex')
const accounts = ['admin', 'listener'].map(username => ({ username, password: password() }))
const env = {
  ...process.env, NODE_ENV: 'production', HOSTNAME: '127.0.0.1',
  DATABASE_URL: 'file:' + db.replaceAll('\\', '/'), USER_CONFIG_PATH: path.join(temp, 'users.json'),
  AUDIO_CACHE_DIR: path.join(temp, 'audio'), AUTH_SECRET: password(),
}

async function openServer(database) {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  probe.close()
  await once(probe, 'close')
  const url = 'http://127.0.0.1:' + port
  const child = spawn(process.execPath, ['.next/standalone/server.js'], {
    windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...env, PORT: String(port), DATABASE_URL: 'file:' + database.replaceAll('\\', '/') },
  })
  const exited = once(child, 'exit')
  server = async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await exited
  }
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('生产进程启动失败')
    const res = await fetch(url + '/api/auth/me', { signal: AbortSignal.timeout(2000) }).catch(() => null)
    if (res?.ok) return url
    await delay(100)
  }
  throw new Error('生产进程未就绪')
}

async function login(base, account) {
  let cookie = ''
  async function transport(url, init) {
    const headers = new Headers(init.headers)
    if (cookie) headers.set('Cookie', cookie)
    const response = await fetch(url, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(15000) })
    const cookies = response.headers.getSetCookie()
    if (cookies.length) cookie = cookies.map(item => item.split(';')[0]).join('; ')
    return response
  }
  const api = createListenerClient(base, transport)
  const session = await api.request('POST /api/auth/login', { body: account })
  assert.equal(session.user.username, account.username)
  assert.equal((await api.request('GET /api/auth/me', {})).username, account.username)
  return { ...api, raw: (path, init = {}) => transport(base + path, init) }
}

let server
try {
  await writeFile(env.USER_CONFIG_PATH, JSON.stringify(accounts), { mode: 0o600 })
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { env, timeout: 60000 })
  const base = await openServer(db)
  const initial = await login(base, accounts[0])
  const firstPassword = accounts[0].password
  accounts[0].password = password()
  await initial.request('POST /api/auth/change-password', { body: { currentPassword: firstPassword, newPassword: accounts[0].password } })
  const admin = await login(base, accounts[0])
  const imported = await admin.raw('/api/admin/platform-plugins', {
    method: 'POST', headers: { 'Content-Type': 'text/javascript' },
    body: await readFile('examples/platform-plugins/demo-catalog.js', 'utf8'),
  })
  assert.equal(imported.ok, true, '离线示例导入失败: ' + imported.status)
  const user = await login(base, accounts[1])
  assert.equal((await user.raw('/api/admin/cache')).status, 403)
  const query = { source: 'demo', keyword: '示例', limit: 1 }
  const first = await user.request('GET /api/search', { query })
  assert.ok(first.nextCursor)
  const next = await user.request('GET /api/search', { query: { ...query, page: 2, cursor: first.nextCursor } })
  const uid = first.list[0].uid
  assert.notEqual(next.list[0].uid, uid)
  const track = await user.request('GET /api/track', { query: { uid } })
  assert.equal(track.uid, uid)
  await user.request('POST /api/history', { body: { musicInfo: track.musicInfo } })
  await user.request('POST /api/favorites', { body: { id: uid } })
  const { id } = await user.request('POST /api/playlists', { body: { name: '离线测试' } })
  await user.request('POST /api/playlists/{id}/songs', { path: { id }, body: { songIds: [uid] } })
  assert.equal((await admin.request('GET /api/favorites', { query: {} })).total, 0)
  const metrics = await (await admin.raw('/api/admin/cache')).json()
  assert.ok(metrics.data.listener['search:other'].requests >= 2)
  await checkDevices(base, admin, uid)
  const restored = path.join(temp, 'restored.db')
  const original = new DatabaseSync(db, { readOnly: true })
  try { await backup(original, restored) } finally { original.close() }
  await server()
  const restoredUser = await login(await openServer(restored), accounts[1])
  assert.equal((await restoredUser.request('GET /api/playlists/{id}', { path: { id } })).entries[0].songId, uid)
  assert.equal((await restoredUser.request('GET /api/history', { query: {} })).list[0].songId, uid)
  assert.equal((await restoredUser.request('GET /api/favorites', { query: {} })).list[0].songId, uid)
  await restoredUser.request('POST /api/auth/logout', {})
  await assert.rejects(restoredUser.request('GET /api/playlists', {}), { status: 401 })
  process.stdout.write('Listener API + SQLite restore OK\n')
} finally {
  await server?.()
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}

async function checkDevices(base, admin, uid) {
  const make = async (deviceName, account = accounts[1]) => {
    let pair
    const api = createDeviceClient(base, () => pair?.accessToken, async (url, init) => {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) })
      if (url.includes('/api/v1/auth/')) {
        assert.match(response.headers.get('cache-control'), /no-store/)
        assert.equal(response.headers.get('set-cookie'), null)
      }
      return response
    })
    pair = await api.request('POST /api/v1/auth/login', { body: { ...account, deviceName } })
    assert.equal(pair.expiresIn, 900)
    assert.equal(pair.accessToken.split('.').length, 3)
    return { api, pair, refresh: async (refreshToken = pair.refreshToken) => {
      pair = await api.request('POST /api/v1/auth/refresh', { body: { refreshToken } })
      return pair
    } }
  }
  const phone = await make('phone')
  const desktop = await make('desktop')
  const operator = await make('operator', accounts[0])
  const settings = (await (await admin.raw('/api/admin/site-settings')).json()).data
  assert.equal(settings.directPlayback, false)
  assert.equal(settings.directPlaybackProbe, true)
  const update = (directPlayback, directPlaybackProbe) => admin.raw('/api/admin/site-settings', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...settings, directPlayback, directPlaybackProbe }),
  })
  assert.equal((await update('true')).status, 400)
  assert.equal((await update(true, 'false')).status, 400)
  assert.equal((await update(true, false)).status, 200)
  assert.equal((await update(true)).status, 200)
  assert.equal((await (await admin.raw('/api/admin/site-settings')).json()).data.directPlaybackProbe, false)
  assert.equal((await (await admin.raw('/api/admin/site-settings')).json()).data.directPlayback, true)
  assert.equal((await update(false)).status, 200)
  const proxy = await phone.api.request('POST /api/music-url', { body: { uid } })
  assert.equal(proxy.mode, 'proxy')
  assert.ok(proxy.url.startsWith('/api/audio?'))
  const bearer = value => ({ headers: { Authorization: 'Bearer ' + value } })
  assert.equal((await admin.raw('/api/admin/cache', bearer(operator.pair.accessToken))).status, 403)
  assert.equal((await admin.raw('/api/favorites', bearer('invalid'))).status, 401)
  assert.equal((await phone.api.request('GET /api/v1/auth/devices', {})).list.length, 2)
  await operator.api.request('DELETE /api/v1/auth/devices/{id}', { path: { id: phone.pair.deviceId } })
  assert.equal((await phone.api.request('GET /api/v1/auth/me', {})).username, 'listener')
  const next = await phone.refresh()
  assert.ok(next.refreshToken !== phone.pair.refreshToken)
  await assert.rejects(phone.refresh(phone.pair.refreshToken), { status: 401 })
  await assert.rejects(phone.api.request('GET /api/favorites', { query: {} }), { status: 401 })
  await assert.rejects(phone.refresh(), { status: 401 })
  const tablet = await make('tablet')
  await desktop.api.request('DELETE /api/v1/auth/devices/{id}', { path: { id: tablet.pair.deviceId } })
  await assert.rejects(tablet.refresh(), { status: 401 })
  await desktop.api.request('POST /api/v1/auth/logout-all', {})
  await assert.rejects(desktop.api.request('GET /api/v1/auth/me', {}), { status: 401 })
  const changed = await make('changed')
  const previous = accounts[1].password
  const replacement = password()
  await changed.api.request('POST /api/auth/change-password', { body: { currentPassword: previous, newPassword: replacement } })
  await assert.rejects(changed.api.request('GET /api/v1/auth/me', {}), { status: 401 })
  await assert.rejects(changed.refresh(), { status: 401 })
  // 恢复夹具的密码，让重启后的用户配置与数据库保持一致。
  const fresh = await make('fresh', { username: 'listener', password: replacement })
  await fresh.api.request('POST /api/auth/change-password', { body: { currentPassword: replacement, newPassword: previous } })
  await operator.api.request('POST /api/v1/auth/logout', {})
  await assert.rejects(operator.refresh(), { status: 401 })
}
