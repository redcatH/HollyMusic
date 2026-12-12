import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { MAX_PLUGIN_BYTES } from '@/lib/platform-plugins'
import { parseCatalogPage, parseManifest } from './platform-plugin-contract'
import { runSourceTestJob } from './source-test-runner'

it('插件预检：使用生产隔离进程，不写入数据库或修改绑定', async () => {
  const file = process.env.HOLLY_PLUGIN_FILE
  const content = await readFile(file || 'examples/platform-plugins/demo-catalog.js', 'utf8')
  expect(Buffer.byteLength(content)).toBeLessThanOrEqual(MAX_PLUGIN_BYTES)
  const manifest = parseManifest(await runSourceTestJob({ action: 'platformInspect', content }, undefined, 5000))
  expect(manifest.platforms.length).toBeGreaterThan(0)
  // 仅自动调用仓库的离线示例，不向第三方发送请求。
  if (file) return
  const [platform] = manifest.platforms
  const capability = 'searchSongs'
  const raw = await runSourceTestJob({
    action: 'platformCall', content, platform: platform.id, capability, origins: platform.origins,
    input: { keyword: '示例', limit: 1 },
  })
  expect(parseCatalogPage(raw, capability, platform.id, 1)).toMatchObject({ hasMore: true, total: 2 })
}, 15000)
