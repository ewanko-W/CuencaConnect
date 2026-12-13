import { describe, expect, it } from 'vitest'
import { checkVideo, MAX_VIDEO_BYTES, readMp4Duration, roundDuration, videoTypeOf } from './videoValidation'

function file(type: string, size = 1000, name = 'clip') {
  const blob = new Blob([new Uint8Array(Math.min(size, 10))], { type })
  // Report a larger size without allocating it.
  Object.defineProperty(blob, 'size', { value: size })
  return Object.assign(blob, { name })
}

const seconds = (n: number) => async () => n

describe('videoTypeOf', () => {
  it('accepts MP4, MOV, and WebM', () => {
    expect(videoTypeOf(file('video/mp4'))).toBe('video/mp4')
    expect(videoTypeOf(file('video/quicktime'))).toBe('video/quicktime')
    expect(videoTypeOf(file('video/webm;codecs=vp9'))).toBe('video/webm')
  })

  it('falls back to the file extension when the phone gives no type', () => {
    expect(videoTypeOf(file('', 1000, 'IMG_0001.MOV'))).toBe('video/quicktime')
    expect(videoTypeOf(file('', 1000, 'clip.avi'))).toBeNull()
  })

  it('rejects other formats', () => {
    expect(videoTypeOf(file('video/3gpp'))).toBeNull()
    expect(videoTypeOf(file('image/jpeg'))).toBeNull()
  })
})

describe('checkVideo', () => {
  it('accepts a 30-second MP4 and records its duration', async () => {
    const result = await checkVideo(file('video/mp4', 8_000_000), seconds(30.02))
    expect(result).toMatchObject({ ok: true, video: { mimeType: 'video/mp4', sizeBytes: 8_000_000, durationSeconds: 30.1 } })
  })

  it('rejects a video longer than 60 seconds', async () => {
    const result = await checkVideo(file('video/mp4'), seconds(120))
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/60 seconds/) })
  })

  it('rounds up, so 60.04 seconds is too long, matching the database rule', async () => {
    expect(roundDuration(60.04)).toBe(60.1)
    expect((await checkVideo(file('video/mp4'), seconds(60.04))).ok).toBe(false)
    expect((await checkVideo(file('video/mp4'), seconds(60))).ok).toBe(true)
  })

  it('rejects a video larger than 50 MB without reading it', async () => {
    let read = false
    const result = await checkVideo(file('video/mp4', MAX_VIDEO_BYTES + 1), async () => {
      read = true
      return 10
    })
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/50 MB/) })
    expect(read).toBe(false)
  })

  it('rejects unsupported formats and unreadable files', async () => {
    expect((await checkVideo(file('video/x-msvideo'), seconds(10))).ok).toBe(false)
    const unreadable = await checkVideo(file('video/mp4'), async () => {
      throw new Error('decode error')
    })
    expect(unreadable).toEqual({ ok: false, error: expect.stringMatching(/could not be read/) })
  })
})

/** Builds a minimal MP4: ftyp, a large mdat, then moov > mvhd (as phones often write it). */
function mp4(version: 0 | 1, timescale: number, duration: number, moovFirst = false): Blob {
  const box = (type: string, payload: Uint8Array) => {
    const out = new Uint8Array(8 + payload.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, out.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(payload, 8)
    return out
  }
  const mvhdBody = new Uint8Array(version === 1 ? 32 : 20)
  const v = new DataView(mvhdBody.buffer)
  v.setUint8(0, version)
  if (version === 1) {
    v.setUint32(20, timescale)
    v.setBigUint64(24, BigInt(duration))
  } else {
    v.setUint32(12, timescale)
    v.setUint32(16, duration)
  }
  const moov = box('moov', box('mvhd', mvhdBody))
  const parts = [box('ftyp', new Uint8Array(8)), box('mdat', new Uint8Array(4096))]
  return new Blob(moovFirst ? [parts[0], moov, parts[1]] : [...parts, moov], { type: 'video/mp4' })
}

describe('readMp4Duration (no decoding needed)', () => {
  it('reads the duration from the movie header, wherever the header is', async () => {
    expect(await readMp4Duration(mp4(0, 600, 18000))).toBe(30)
    expect(await readMp4Duration(mp4(0, 1000, 75000, true))).toBe(75)
  })

  it('reads 64-bit (version 1) headers', async () => {
    expect(await readMp4Duration(mp4(1, 90000, 90000 * 12))).toBe(12)
  })

  it('returns null for a file without a movie header', async () => {
    expect(await readMp4Duration(new Blob([new Uint8Array(64)], { type: 'video/mp4' }))).toBeNull()
  })

  it('lets checkVideo reject a 75-second MP4 using only the header', async () => {
    const result = await checkVideo(Object.assign(mp4(0, 1000, 75000), { name: 'long.mp4' }))
    expect(result).toEqual({ ok: false, error: expect.stringMatching(/60 seconds/) })
  })
})
