// 音源信息（来自自定义源脚本）
export interface SourceInfo extends Record<string, unknown> {
  name?: string
  description?: string
  sources: Record<string, {
    type: string
    actions: string[]
    qualitys: string[]
  }>
}

// 只约束宿主调用协议，脚本返回值仍需由业务层逐项校验。
export interface SourceSlot {
  loadScript(scriptPath: string): Promise<SourceInfo>
  getMusicUrl(source: string, musicInfo: object, quality?: string): Promise<unknown>
  getLyric(source: string, musicInfo: object): Promise<unknown>
  getPic(source: string, musicInfo: object): Promise<unknown>
  dispose(): Promise<void> | void
}

export type ValidationResult =
  | { ok: true; sourceInfo: SourceInfo }
  | { ok: false; error: string }

type Method = 'getMusicUrl' | 'getLyric' | 'getPic'
type SlotCall = {
  [K in Method]: { method: K; args: Parameters<SourceSlot[K]> }
}[Method]

export interface Payloads {
  'slot.create': Record<string, never>
  'slot.load': { slotId: number; scriptPath: string }
  'slot.call': { slotId: number } & SlotCall
  'slot.dispose': { slotId: number }
}

export interface Results {
  'slot.create': { slotId: number }
  'slot.load': SourceInfo
  'slot.call': unknown
  'slot.dispose': null
}

export type Command =
  | { t: 'ping'; reqId: number }
  | { t: 'shutdown'; reqId: number }
  | { t: 'validate'; reqId: number; content: string }
  | { [K in keyof Payloads]: { t: K; reqId: number } & Payloads[K] }[keyof Payloads]

export type Reply<T = unknown> =
  | { t: 'pong'; reqId: number }
  | { t: 'result'; reqId: number; ok: true; value: T }
  | { t: 'result'; reqId: number; ok: false; error: { message: string } }

export function errorMessage(error: unknown): string {
  return error && typeof error === 'object' && 'message' in error && error.message
    ? String(error.message)
    : String(error)
}
