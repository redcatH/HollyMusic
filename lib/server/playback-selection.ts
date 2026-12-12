import { QUALITY_ORDER } from '@/lib/quality-options'
import type { QualityType } from '@/lib/types/music'

export const PLAYBACK_BUDGET_MS = 24_000

export function playbackQualities(quality: QualityType, surround = false, exact = false): QualityType[] {
  const index = QUALITY_ORDER.indexOf(quality)
  if (exact || index < 0) return [quality]
  const stereo = QUALITY_ORDER.slice(index)
  return surround ? ['atmos_plus', ...stereo] : stereo
}
