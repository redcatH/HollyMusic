import { KeyRound } from 'lucide-react'
import type { AICreds } from '@/lib/ai-creds'

interface Props {
  aiCreds: AICreds
  setAiCreds: (value: AICreds) => void
}

export function AiCredentialFields({ aiCreds, setAiCreds }: Props) {
  return (
    <div className="mb-3 grid gap-2 md:grid-cols-3">
      <div className="md:col-span-2">
        <label className="mb-1 block text-[10px] text-muted-foreground">API Base URL</label>
        <input
          value={aiCreds.baseUrl}
          onChange={e => setAiCreds({ ...aiCreds, baseUrl: e.target.value })}
          className="w-full rounded-md bg-background px-2 py-1.5 text-xs outline-none ring-1 ring-border focus:ring-primary"
        />
      </div>
      <div>
        <label className="mb-1 block text-[10px] text-muted-foreground">模型</label>
        <input
          value={aiCreds.model}
          onChange={e => setAiCreds({ ...aiCreds, model: e.target.value })}
          className="w-full rounded-md bg-background px-2 py-1.5 text-xs outline-none ring-1 ring-border focus:ring-primary"
        />
      </div>
      <div className="md:col-span-3">
        <label className="mb-1 flex items-center gap-1 text-[10px] text-muted-foreground">
          <KeyRound className="h-3 w-3" /> API Key（留空用服务端 OPENAI_API_KEY）
        </label>
        <input
          type="password"
          value={aiCreds.apiKey}
          onChange={e => setAiCreds({ ...aiCreds, apiKey: e.target.value })}
          placeholder="sk-..."
          autoComplete="off"
          className="w-full rounded-md bg-background px-2 py-1.5 text-xs outline-none ring-1 ring-border focus:ring-primary"
        />
      </div>
    </div>
  )
}
