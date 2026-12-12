import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

function dependencies(directory: string): string[] {
  const files = ts.sys.readDirectory(directory, ['.ts', '.tsx'])
  return files.filter(file => !/\.(test|bench)\.tsx?$/.test(file)).flatMap(file => {
    const imports = ts.preProcessFile(readFileSync(file, 'utf8'), true, true).importedFiles
    return imports.map(({ fileName }) => {
      if (fileName.startsWith('@/')) return fileName.slice(2)
      if (fileName.startsWith('@@/')) return 'frontend/src/' + fileName.slice(3)
      return fileName.startsWith('.') ? path.posix.join(path.posix.dirname(file), fileName) : fileName
    })
  })
}

describe('听众端依赖边界（含 type-only 导入）', () => {
  it('契约只能依赖自身', () => {
    expect(dependencies('lib/contracts').filter(name => !name.startsWith('lib/contracts/'))).toEqual([])
  })

  it('前端不能引用服务实现或数据库', () => {
    const imports = ['lib/api', 'lib/sdk', 'lib/store', 'hooks', 'components', 'frontend/src'].flatMap(dependencies)
    expect(imports.filter(name => /^(app\/|lib\/(services|server|adapters|db|generated|music-core)(\/|$))/.test(name))).toEqual([])
  })

  it('服务端不能从客户端取数据类型', () => {
    const imports = ['app', 'lib/services', 'lib/server'].flatMap(dependencies)
    expect(imports.filter(name => /^(lib\/api|frontend|components|hooks)(\/|$)/.test(name))).toEqual([])
  })
})

function parseFile(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
}

// 静态核对接口，不初始化数据库、任务或音源进程。
const contracts = parseFile('lib/contracts/listener.ts')
for (const name of ['ListenerApi', 'ListenerMedia']) {
  const declaration = contracts.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === name)
  if (!declaration || !ts.isInterfaceDeclaration(declaration)) throw new Error('缺少接口: ' + name)
  const operations = declaration.members.map(member => {
    if (!member.name || !ts.isStringLiteral(member.name)) throw new Error('接口须声明 HTTP 方法和路径')
    return member.name.text
  })
  it.each(operations)(name + ' %s 对应已实现的非管理路由', operation => {
    const [method, url] = operation.split(' ')
    expect(url).toMatch(/^\/api\//)
    expect(url).not.toMatch(/^\/api\/(admin|setup)(\/|$)/)
    const route = parseFile('app' + url.replace(/\{(\w+)\}/g, '[$1]') + '/route.ts')
    const methods = route.statements.filter(ts.isFunctionDeclaration)
      .filter(fn => fn.modifiers?.some(mod => mod.kind === ts.SyntaxKind.ExportKeyword))
      .map(fn => fn.name?.text)
    expect(methods).toContain(method)
  })
}
