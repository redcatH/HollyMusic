import type { LyricWord } from '@/lib/utils/lrc'

interface Props {
  words: LyricWord[]
  time: number
}

/** 使用播放器 useAudioProgress 已同步的时间，暂停、缓冲和跳转无需另起时钟。 */
export function TimedLyricLine({ words, time }: Props) {
  return words.map(({ text, start, duration }, i) => {
    const progress = duration > 0 ? (time - start) / duration : Number(time >= start)
    if (progress >= 1) return <span key={i}>{text}</span>
    if (progress <= 0) return <span key={i} className="text-muted-foreground">{text}</span>
    return (
      <span
        key={i}
        className="bg-clip-text text-transparent"
        style={{
          backgroundImage: `linear-gradient(90deg, var(--foreground) ${progress * 100}%, var(--muted-foreground) 0)`,
        }}
      >{text}</span>
    )
  })
}
