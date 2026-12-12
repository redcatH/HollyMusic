import type { SearchResult } from '../../contracts/music.ts'
import type { BUILTIN_PLATFORM_IDS } from '../../platform-plugins.ts'
import type { SearchProvider } from './common.ts'
import { kw } from './kw.ts'
import { kg } from './kg.ts'
import { tx } from './tx.ts'
import { wy } from './wy.ts'
import { mg } from './mg.ts'

export { kw, kg, tx, wy, mg }
export { getSearchPageSize } from './common.ts'

type Builtin = typeof BUILTIN_PLATFORM_IDS[number]
const providers = { kw, kg, tx, wy, mg } satisfies Record<Builtin, SearchProvider>

export async function search(source: string, keyword: string, page = 1, limit = 30): Promise<SearchResult> {
  if (!Object.hasOwn(providers, source)) throw new Error(`不支持的音源: ${source}`)
  return providers[source as Builtin].search(keyword, page, limit)
}
