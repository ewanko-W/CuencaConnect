import { afterEach, describe, expect, it, vi } from 'vitest'
import { BEEP_HZ, createAlarmTone, REPEAT_MS } from './alarmTone'

function fakeContext() {
  const frequencies: number[] = []
  class Ctx {
    state: AudioContextState = 'suspended'
    currentTime = 0
    destination = {}
    resume = vi.fn(async () => {
      this.state = 'running'
    })
    createOscillator() {
      const osc = { type: 'sine', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }
      queueMicrotask(() => frequencies.push(osc.frequency.value))
      return osc
    }
    createGain() {
      return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }
    }
  }
  return { Ctor: Ctx as unknown as new () => AudioContext, frequencies }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('alarm tone', () => {
  it('does nothing when Web Audio is missing', async () => {
    const tone = createAlarmTone(() => undefined)
    expect(tone.supported).toBe(false)
    expect(await tone.unlock()).toBe(false)
    tone.start()
    expect(tone.playing).toBe(false)
  })

  it('plays nothing before it is unlocked by a user gesture', () => {
    const { Ctor, frequencies } = fakeContext()
    const tone = createAlarmTone(() => Ctor)
    tone.start()
    expect(tone.playing).toBe(false)
    expect(frequencies).toEqual([])
  })

  it('beeps twice at 880 Hz every two seconds until stopped', async () => {
    vi.useFakeTimers()
    const { Ctor, frequencies } = fakeContext()
    const tone = createAlarmTone(() => Ctor)
    expect(await tone.unlock()).toBe(true)
    expect(tone.unlocked).toBe(true)
    tone.start()
    await Promise.resolve()
    expect(frequencies).toEqual([BEEP_HZ, BEEP_HZ])
    vi.advanceTimersByTime(REPEAT_MS)
    await Promise.resolve()
    expect(frequencies).toHaveLength(4)
    tone.stop()
    expect(tone.playing).toBe(false)
    vi.advanceTimersByTime(REPEAT_MS * 3)
    await Promise.resolve()
    expect(frequencies).toHaveLength(4)
  })
})
