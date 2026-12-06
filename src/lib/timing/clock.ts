/**
 * Clock correction for the timing log. Devices' clocks differ from the
 * server's, so each client measures its offset with the midpoint method:
 *
 *   offset = server time - (send time + receive time) / 2
 *
 * The true offset lies within half the round trip of this estimate, so the
 * sample with the shortest round trip is kept (as NTP does).
 */
export interface ClockSample {
  /** Local time (ms) when the request was sent. */
  sentAt: number
  /** Server time (ms) in the response. */
  serverAt: number
  /** Local time (ms) when the response arrived. */
  receivedAt: number
}

export interface ClockOffset {
  /** Add to a local time to get server time (ms). */
  offsetMs: number
  roundTripMs: number
}

export function offsetFromSample(sample: ClockSample): ClockOffset {
  return {
    offsetMs: Math.round(sample.serverAt - (sample.sentAt + sample.receivedAt) / 2),
    roundTripMs: Math.round(sample.receivedAt - sample.sentAt),
  }
}

/** The estimate from the sample with the shortest round trip (null if none is usable). */
export function bestOffset(samples: readonly ClockSample[]): ClockOffset | null {
  const usable = samples.filter((s) => Number.isFinite(s.serverAt) && s.receivedAt >= s.sentAt)
  if (usable.length === 0) return null
  return offsetFromSample(usable.reduce((best, s) => (s.receivedAt - s.sentAt < best.receivedAt - best.sentAt ? s : best)))
}

/** Asks the server for its time a few times and returns the best estimate. */
export async function measureClockOffset(
  fetchServerTime: () => Promise<number>,
  count = 3,
  now: () => number = Date.now,
): Promise<ClockOffset | null> {
  const samples: ClockSample[] = []
  for (let i = 0; i < count; i += 1) {
    const sentAt = now()
    const serverAt = await fetchServerTime()
    samples.push({ sentAt, serverAt, receivedAt: now() })
  }
  return bestOffset(samples)
}
