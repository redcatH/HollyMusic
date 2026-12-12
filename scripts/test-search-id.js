#!/usr/bin/env node
// scripts/test-search-id.js
// 测试不同音源搜索返回的 id 格式，分析跨源 songmid 碰撞情况
// 用法: node scripts/test-search-id.js [关键词] [每源数量]
//   默认: 关键词="周杰伦", 每源数量=20
//
// 直接走与生产相同的内置适配器，Node 24 可通过 CJS 入口加载 TS。
const fs = require('fs')
const path = require('path')
const { search } = require('../lib/music-core/music-search')

function analyzeId(id) {
  if (id == null) return { type: 'null', len: 0, sample: '' }
  const s = String(id)
  const len = s.length
  let type
  if (/^\d+$/.test(s)) type = '纯数字'
  else if (/^[a-zA-Z0-9]+$/.test(s)) type = '字母数字'
  else if (/^[a-zA-Z0-9+/=_-]+$/.test(s)) type = '含特殊符号'
  else type = '其他'
  return { type, len, sample: s }
}

// ============================================================
// 主流程
// ============================================================
async function main() {
  const keyword = process.argv[2] || '周杰伦'
  const limit = parseInt(process.argv[3] || '20', 10)
  console.log(`\n========================================`)
  console.log(`搜索关键词: ${keyword}  每源数量: ${limit}`)
  console.log(`========================================\n`)

  const sources = ['kg', 'kw', 'tx', 'wy', 'mg']

  const allResults = {}        // 各源归一化后的歌曲列表
  const rawSamples = {}        // 各源适配后样本（前3条）
  const idStats = {}           // 各源 id 格式统计
  const failures = {}

  for (const key of sources) {
    process.stdout.write(`[${key}] 搜索中... `)
    try {
      const { list } = await search(key, keyword, 1, limit)
      allResults[key] = list
      rawSamples[key] = list.slice(0, 3)
      // 统计 id 格式
      const stats = { 纯数字: 0, 字母数字: 0, 含特殊符号: 0, 其他: 0, 长度分布: {} }
      for (const item of list) {
        const a = analyzeId(item.songmid)
        stats[a.type] = (stats[a.type] || 0) + 1
        const lenKey = `${a.len}位`
        stats.长度分布[lenKey] = (stats.长度分布[lenKey] || 0) + 1
      }
      idStats[key] = stats
      console.log(`成功 ${list.length} 条`)
    } catch (e) {
      failures[key] = e.message
      allResults[key] = []
      console.log(`失败: ${e.message}`)
    }
  }

  // ---------- 保存原始数据到文件 ----------
  const outDir = path.join(__dirname, 'search-id-output')
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true })

  const ts = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19)
  const outFile = path.join(outDir, `search-${ts}.json`)
  const report = {
    keyword,
    limit,
    timestamp: ts,
    idStats,
    failures,
    rawSamples,
    songs: allResults,
  }
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2), 'utf8')
  console.log(`\n原始数据已保存: ${outFile}`)

  // ---------- 打印 id 格式统计 ----------
  console.log(`\n========================================`)
  console.log(`各源 songmid 格式统计`)
  console.log(`========================================`)
  for (const key of ['kw', 'kg', 'tx', 'wy', 'mg']) {
    if (!idStats[key]) continue
    const s = idStats[key]
    console.log(`\n[${key}] 共 ${allResults[key].length} 条`)
    console.log(`  格式: 纯数字=${s['纯数字']}, 字母数字=${s['字母数字']}, 含特殊符号=${s['含特殊符号']}, 其他=${s['其他']}`)
    console.log(`  长度分布: ${JSON.stringify(s.长度分布)}`)
    // 打印前3个样本
    const samples = (allResults[key] || []).slice(0, 3).map(i => i.songmid)
    console.log(`  样本: ${JSON.stringify(samples)}`)
  }

  // ---------- 跨源碰撞检测 ----------
  console.log(`\n========================================`)
  console.log(`跨源 songmid 碰撞检测`)
  console.log(`========================================`)
  // 按 songmid 分组，记录每个 songmid 出现在哪些源
  const songmidMap = {}  // songmid -> [source...]
  for (const key of Object.keys(allResults)) {
    for (const item of allResults[key]) {
      const mid = String(item.songmid)
      if (!songmidMap[mid]) songmidMap[mid] = []
      if (!songmidMap[mid].includes(key)) songmidMap[mid].push(key)
    }
  }
  const collisions = []
  for (const [mid, srcs] of Object.entries(songmidMap)) {
    if (srcs.length > 1) collisions.push({ songmid: mid, sources: srcs })
  }

  if (collisions.length === 0) {
    console.log(`\n未发现跨源 songmid 碰撞（样本量可能不足）`)
  } else {
    console.log(`\n发现 ${collisions.length} 个跨源碰撞的 songmid:`)
    for (const c of collisions.slice(0, 20)) {
      console.log(`  songmid="${c.songmid}" 出现在源: ${c.sources.join(', ')}`)
      // 打印碰撞歌曲的名称以供人工核对
      for (const src of c.sources) {
        const item = allResults[src].find(i => String(i.songmid) === c.songmid)
        if (item) console.log(`    [${src}] ${item.name} - ${item.singer}`)
      }
    }
  }

  // ---------- 候选 id 方案对比 ----------
  console.log(`\n========================================`)
  console.log(`候选 id 方案唯一性对比`)
  console.log(`========================================`)
  // 方案A: 纯 songmid（当前 getStarred/search 的做法）
  // 方案B: source-songmid（stream 期望的格式）
  // 方案C: source-songmid-hash（kg 用 hash，tx 用 strMediaMid 等）
  const schemes = {
    'A: 纯songmid(当前)': new Set(),
    'B: source-songmid': new Set(),
    'C: source-songmid-辅助id': new Set(),
  }
  let totalA = 0, totalB = 0, totalC = 0
  for (const key of Object.keys(allResults)) {
    for (const item of allResults[key]) {
      const a = String(item.songmid)
      const b = `${key}-${item.songmid}`
      // 辅助 id: kg 用 hash, tx 用 strMediaMid, mg 用 copyrightId, 其他用 songmid
      let aux = item.songmid
      if (key === 'kg' && item.hash) aux = item.hash
      else if (key === 'tx' && item.strMediaMid) aux = item.strMediaMid
      else if (key === 'mg' && item.copyrightId) aux = item.copyrightId
      const c = `${key}-${item.songmid}-${aux}`
      schemes['A: 纯songmid(当前)'].add(a)
      schemes['B: source-songmid'].add(b)
      schemes['C: source-songmid-辅助id'].add(c)
      totalA++; totalB++; totalC++
    }
  }
  for (const [name, set] of Object.entries(schemes)) {
    const total = name.startsWith('A') ? totalA : name.startsWith('B') ? totalB : totalC
    const dup = total - set.size
    console.log(`  ${name}: 总数=${total}, 去重后=${set.size}, 重复=${dup} ${dup === 0 ? '✓ 唯一' : '✗ 有重复'}`)
  }

  console.log(`\n========================================`)
  console.log(`分析完成`)
  console.log(`========================================`)
  console.log(`结论建议:`)
  console.log(`  - 若方案B(source-songmid)重复=0，说明加 source 前缀即可解决跨源碰撞`)
  console.log(`  - 若方案B仍有重复，需用方案C(加辅助id)或换用更唯一的字段`)
  console.log(`  - 详细数据见: ${outFile}\n`)
}

main().catch(e => {
  console.error('测试脚本异常:', e && e.message)
  console.error(e && e.stack)
  process.exit(1)
})
