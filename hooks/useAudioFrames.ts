import { useCallback, useRef, type RefObject } from 'react'

export function useVolumeFade(audioRef: RefObject<HTMLAudioElement | null>) {
  const volumeFadeRef = useRef<{ frame: number | null; target: number; resolve: () => void } | null>(null)
  /** 当前音量渐变。取消时也要结束旧 Promise，避免暂停流程卡在 await。 */

  const cancelVolumeFade = useCallback(() => {
    const activeFade = volumeFadeRef.current
    if (!activeFade) return
    if (activeFade.frame !== null) cancelAnimationFrame(activeFade.frame)
    volumeFadeRef.current = null
    activeFade.resolve()
  }, [])

  /** 参考 lxserver 的渐进音量：使用 rAF，快速重复操作会取消上一段过渡。 */
  const fadeVolume = useCallback((target: number, duration: number): Promise<void> => {
    const audio = audioRef.current
    if (!audio) return Promise.resolve()

    cancelVolumeFade()
    const from = Math.max(0, Math.min(1, audio.volume))
    const to = Math.max(0, Math.min(1, target))
    // rAF 在后台标签页会冻结：隐藏时走瞬时路径，保证 load()/pause() 的 await 不悬挂、音量不滞留 0。
    if (duration <= 0 || document.hidden || Math.abs(from - to) < 0.001) {
      audio.volume = to
      return Promise.resolve()
    }

    return new Promise(resolve => {
      const activeFade = { frame: null as number | null, target: to, resolve }
      volumeFadeRef.current = activeFade
      const start = performance.now()
      const tick = (now: number) => {
        if (volumeFadeRef.current !== activeFade) return
        // 个别浏览器的 rAF 时间戳可能短暂早于 performance.now()；必须双向截断。
        // 否则负进度代入缓动公式会算出大于 1 的音量并抛出 DOMException，
        // 从而中断暂停流程。
        const progress = Math.max(0, Math.min(1, (now - start) / duration))
        // easeInOutQuad：起止柔和，中段自然加速，避免线性音量变化的突兀感。
        const eased = progress < 0.5
          ? 2 * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 2) / 2
        audio.volume = Math.max(0, Math.min(1, from + (to - from) * eased))

        if (progress < 1) {
          activeFade.frame = requestAnimationFrame(tick)
          return
        }
        audio.volume = to
        volumeFadeRef.current = null
        resolve()
      }
      activeFade.frame = requestAnimationFrame(tick)
    })
  }, [audioRef, cancelVolumeFade])

  const finishFade = useCallback(() => {
    const fade = volumeFadeRef.current
    if (!fade) return
    cancelVolumeFade()
    if (audioRef.current) audioRef.current.volume = fade.target
  }, [audioRef, cancelVolumeFade])

  return { cancelVolumeFade, fadeVolume, finishFade }
}

export function useAudioProgress(
  audioRef: RefObject<HTMLAudioElement | null>,
  pendingSeekRef: RefObject<number | null>,
  optsRef: RefObject<{ onTimeUpdate?: (time: number) => void }>,
) {
  const rafRef = useRef<number | undefined>(undefined)
  // ------------------------------------------------------------------
  // rAF 进度循环：播放期间高精度更新 currentTime
  // 与 onTimeUpdate（每秒 4 次）互补，提供流畅的进度条动画
  // ------------------------------------------------------------------
  const stopProgress = useCallback(() => {
    if (rafRef.current !== undefined) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = undefined
    }
  }, [])

  const startProgress = useCallback(() => {
    if (rafRef.current !== undefined) return
    const loop = () => {
      const audio = audioRef.current
      if (!audio) { rafRef.current = undefined; return }
      // readyState > 0 才有有效 currentTime
      if (audio.readyState > 0 && pendingSeekRef.current === null) {
        optsRef.current.onTimeUpdate?.(audio.currentTime)
      }
      if (!audio.paused && !audio.ended) {
        rafRef.current = requestAnimationFrame(loop)
      } else {
        rafRef.current = undefined
      }
    }
    rafRef.current = requestAnimationFrame(loop)
  }, [audioRef, pendingSeekRef, optsRef])

  return { startProgress, stopProgress }
}
