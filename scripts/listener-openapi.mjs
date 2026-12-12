import { readFile, writeFile } from 'node:fs/promises'
import ts from 'typescript'

const entry = 'lib/contracts/listener.ts'
const program = ts.createProgram([entry], {
  strict: true, types: [], target: ts.ScriptTarget.ES2020, moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext, noEmit: true,
})
const errors = ts.getPreEmitDiagnostics(program)
if (errors.length) throw new Error(errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'))
const checker = program.getTypeChecker()
const file = program.getSourceFile(entry)
const schemas = {}
const paths = {}
const F = ts.TypeFlags
const typeOf = symbol => checker.getTypeOfSymbolAtLocation(symbol, file)
const required = symbol => !(symbol.flags & ts.SymbolFlags.Optional)

// Only the wire types used by listener.ts are supported. Fail on unknown constructs.
function schema(type) {
  if (type.isUnion()) {
    const variants = type.types.filter(t => !(t.flags & F.Undefined))
    if (variants.length === 1) return schema(variants[0])
    if (variants.every(t => t.isStringLiteral())) return { type: 'string', enum: variants.map(t => t.value) }
    if (type.flags & F.Boolean) return { type: 'boolean' }
    return { anyOf: variants.map(schema) }
  }
  if (type.flags & F.BooleanLiteral) return { type: 'boolean', const: type.intrinsicName === 'true' }
  if (type.isStringLiteral()) return { type: 'string', const: type.value }
  if (type.flags & F.String) return { type: 'string' }
  if (type.flags & F.Number) return { type: 'number' }
  if (type.flags & F.Null) return { type: 'null' }
  if (checker.isArrayType(type)) return { type: 'array', items: schema(checker.getTypeArguments(type)[0]) }
  if (!(type.flags & F.Object) && !type.isIntersection()) throw new Error(checker.typeToString(type))
  const symbol = type.getSymbol()
  if (symbol?.flags & ts.SymbolFlags.Interface) {
    const name = checker.typeToString(type).replace(/[^a-zA-Z0-9]+/g, '_')
    if (!schemas[name]) {
      schemas[name] = {}
      schemas[name] = objectSchema(type)
    }
    return { $ref: '#/components/schemas/' + name }
  }
  return objectSchema(type)
}

function objectSchema(type) {
  const properties = type.getProperties()
  const index = type.getStringIndexType()
  return {
    type: 'object',
    properties: Object.fromEntries(properties.map(p => [p.name, schema(typeOf(p))])),
    required: properties.filter(required).map(p => p.name),
    ...(index && { additionalProperties: schema(index) }),
  }
}

function parameters(input, location) {
  if (!input) return []
  const type = checker.getNonNullableType(typeOf(input))
  const alternatives = type.isUnion() ? type.types : [type]
  const names = new Set(alternatives.flatMap(t => t.getProperties().map(p => p.name)))
  return [...names].map(name => {
    const fields = alternatives.map(t => t.getProperty(name)).filter(Boolean)
    const options = [...new Map(fields.map(p => [checker.typeToString(typeOf(p)), schema(typeOf(p))])).values()]
    return {
      name, in: location, required: required(input) && fields.length === alternatives.length && fields.every(required),
      schema: options.length === 1 ? options[0] : { anyOf: options },
    }
  })
}

const json = schema => ({ 'application/json': { schema } })
const anonymous = ['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/auth/login', '/api/auth/me', '/api/auth/logout', '/api/audio', '/api/cover/{id}']
for (const node of file.statements) {
  if (!ts.isInterfaceDeclaration(node) || !['ListenerApi', 'ListenerMedia'].includes(node.name.text)) continue
  for (const operation of node.members) {
    const [method, path] = operation.name.text.split(' ')
    if (!path.startsWith('/api/') || /^\/api\/(admin|setup)\b/.test(path)) throw new Error(path)
    const op = checker.getTypeAtLocation(operation.type)
    const body = op.getProperty('body')
    const data = op.getProperty('data')
    const success = { description: 'OK' }
    if (data) {
      success.content = json({ type: 'object', required: ['success', 'data'],
        properties: { success: { type: 'boolean', const: true }, data: schema(typeOf(data)) } })
    } else if (method !== 'HEAD') {
      success.content = { '*/*': { schema: { type: 'string', format: 'binary' } } }
    }
    const status = operation.name.text === 'POST /api/playlists' ? 201 : 200
    const responses = { [status]: success, default: { description: 'HTTP error' } }
    if (data) responses.default.content = json({ type: 'object', required: ['success', 'error'], properties: {
      success: { type: 'boolean', const: false },
      error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } },
    } })
    if (path === '/api/audio') responses[206] = { ...success, description: 'Partial Content' }
    paths[path] ??= {}
    paths[path][method.toLowerCase()] = {
      operationId: method.toLowerCase() + path.replace(/\{id\}/g, 'byId').replace(/[/-](\w)/g, (_, c) => c.toUpperCase()),
      ...(anonymous.includes(path) ? { security: [] } : path.startsWith('/api/v1/auth/') ? { security: [{ bearer: [] }] } : {}),
      parameters: ['path', 'query', 'headers'].flatMap(key => parameters(op.getProperty(key), key === 'headers' ? 'header' : key)),
      ...(body && { requestBody: { required: true, content: json(schema(typeOf(body))) } }),
      responses,
    }
  }
}

const doc = {
  openapi: '3.1.0', info: { title: 'HollyMusic Listener API', version: '1.1.0' },
  security: [{ user: [], sessionVersion: [], signature: [] }, { bearer: [] }],
  components: { securitySchemes: {
    bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    user: { type: 'apiKey', in: 'cookie', name: 'holly_user' },
    sessionVersion: { type: 'apiKey', in: 'cookie', name: 'holly_sv' },
    signature: { type: 'apiKey', in: 'cookie', name: 'holly_sig' },
  }, schemas }, paths,
}
const output = 'docs/listener.openapi.json'
const content = JSON.stringify(doc, null, 2) + '\n'
if (process.argv.includes('--check')) {
  if ((await readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== content) throw new Error('请运行 pnpm api:generate 同步听众接口')
} else {
  await writeFile(output, content)
}
