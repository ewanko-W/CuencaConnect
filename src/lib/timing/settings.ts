/** The tester's choices for this device, remembered in this browser. */
export type TestNetwork = 'wifi' | 'cellular' | 'unknown'

export const DEVICE_LABEL_KEY = 'cc.timing.device'
export const NETWORK_KEY = 'cc.timing.network'
export const DEVICE_LABEL_MAX = 40

export interface TestSettings {
  deviceLabel: string
  network: TestNetwork
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readTestSettings(): TestSettings {
  const s = storage()
  const network = s?.getItem(NETWORK_KEY)
  return {
    deviceLabel: (s?.getItem(DEVICE_LABEL_KEY) ?? '').slice(0, DEVICE_LABEL_MAX),
    network: network === 'wifi' || network === 'cellular' ? network : 'unknown',
  }
}

export function saveTestSettings(settings: Partial<TestSettings>): void {
  const s = storage()
  if (!s) return
  try {
    if (settings.deviceLabel !== undefined) {
      s.setItem(DEVICE_LABEL_KEY, settings.deviceLabel.replace(/[\p{Cc}]/gu, '').slice(0, DEVICE_LABEL_MAX))
    }
    if (settings.network !== undefined) s.setItem(NETWORK_KEY, settings.network)
  } catch {
    // Storage full or blocked: the label is simply not remembered.
  }
}
