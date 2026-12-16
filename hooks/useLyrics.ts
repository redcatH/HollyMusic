
import { useEffect, useMemo, useState } from 'react'
import { getLyrics, type LyricsData } from '@/lib/api/lyrics'
import { parseLrc, parseLyrics, findActiveLineIndex, type LrcLine } from '@/lib/utils/lrc'

export function useLyrics(uid: string | undefined, currentTime: number) {
  const [result, setResult] = useState<{ uid: string; data: LyricsData | null } | null>(null)
  const raw = result?.uid === uid ? result?.data : null
  const loading = !!uid && result?.uid !== uid

  useEffect(() => {
    if (!uid) return
    let cancelled = false
    getLyrics(uid)
      .catch(() => null)
      .then(data => { if (!cancelled) setResult({ uid, data }) })
    return () => { cancelled = true }
  }, [uid])

  const lines = useMemo(() => parseLyrics(raw?.lyric, raw?.lxlyric), [raw])
  const translated = useMemo<LrcLine[]>(() => parseLrc(raw?.tlyric), [raw?.tlyric])
  const activeIndex = useMemo(
    () => findActiveLineIndex(lines, currentTime),
    [lines, currentTime]
  )

  return { lines, translated, activeIndex, hasLyric: lines.length > 0, loading }
}
