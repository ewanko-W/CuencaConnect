/**
 * A repeating alarm tone made with the Web Audio API (no audio file): two
 * short 880 Hz beeps every two seconds while it runs. Browsers allow audio
 * only after a user gesture, so unlock() must be called from a click or
 * key press first. Everything is a no-op when Web Audio is missing.
 */
type AudioContextCtor = new () => AudioContext

export interface AlarmTone {
  readonly supported: boolean
  readonly unlocked: boolean
  readonly playing: boolean
  /** Creates or resumes the audio context; true when sound can play. */
  unlock(): Promise<boolean>
  start(): void
  stop(): void
}

export const BEEP_HZ = 880
export const REPEAT_MS = 2000
const BEEP_SECONDS = 0.18
const GAP_SECONDS = 0.28

function defaultCtor(): AudioContextCtor | undefined {
  const g = globalThis as typeof globalThis & { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor }
  return g.AudioContext ?? g.webkitAudioContext
}

export function createAlarmTone(getCtor: () => AudioContextCtor | undefined = defaultCtor): AlarmTone {
  let context: AudioContext | null = null
  let timer: ReturnType<typeof setInterval> | null = null

  function beep(at: number) {
    if (!context) return
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'square'
    oscillator.frequency.value = BEEP_HZ
    // Short fade in and out, so the beep does not click.
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + BEEP_SECONDS)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(at)
    oscillator.stop(at + BEEP_SECONDS + 0.02)
  }

  function ring() {
    if (!context || context.state !== 'running') return
    const now = context.currentTime
    beep(now)
    beep(now + GAP_SECONDS)
  }

  return {
    get supported() {
      return Boolean(getCtor())
    },
    get unlocked() {
      return context?.state === 'running'
    },
    get playing() {
      return timer !== null
    },
    async unlock() {
      const Ctor = getCtor()
      if (!Ctor) return false
      try {
        context ??= new Ctor()
        if (context.state !== 'running') await context.resume()
      } catch {
        return false
      }
      return context.state === 'running'
    },
    start() {
      if (timer !== null || !context) return
      ring()
      timer = setInterval(ring, REPEAT_MS)
    },
    stop() {
      if (timer !== null) clearInterval(timer)
      timer = null
    },
  }
}
