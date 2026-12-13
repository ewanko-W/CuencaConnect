import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { createAlarmTone } from '../../lib/admin/alarmTone'
import {
  acknowledgeCritical,
  fetchUnseenCritical,
  readSoundSetting,
  saveSoundSetting,
  subscribeToCriticalChanges,
  type UnseenCritical,
} from '../../lib/admin/critical'
import { useShownTiming } from '../../lib/timing/hooks'
import { CriticalAlertsContext, type CriticalAlertsState } from './CriticalAlertsContext'

const REPORT_PATH = /^\/admin\/command\/([^/]+)\/?$/

/**
 * Alerts the admin on every /admin page while open critical reports are
 * unseen: keeps the list fresh (Realtime, returning to the tab, coming back
 * online), sets the tab title "(2) Critical Report - CuencaConnect", and
 * plays a repeating tone when sound is on and the browser allows audio.
 * Opening a report at /admin/command/:id counts as seeing it.
 */
export function CriticalAlertsProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [items, setItems] = useState<UnseenCritical[]>([])
  const [failed, setFailed] = useState(false)
  // Reports marked as seen in this page; hidden at once, even if a reload
  // returns before the acknowledgement is saved.
  const seen = useRef(new Set<string>())
  const latest = useRef(0)
  // Timing log (testing only): the first time a report appears in the banner after a Realtime update.
  const liveLoad = useRef(false)
  const [loadedIds, setLoadedIds] = useState<string[] | null>(null)
  useShownTiming(loadedIds, liveLoad, 'critical_banner_shown', 'report')

  const load = useCallback(() => {
    const request = ++latest.current
    fetchUnseenCritical()
      .then((list) => {
        if (request === latest.current) {
          const visible = list.filter((item) => !seen.current.has(item.id))
          setItems(visible)
          setLoadedIds(visible.map((item) => item.id))
        }
      })
      .catch(() => {
        // Keep the last list; the next change or reconnect tries again.
      })
  }, [])

  useEffect(() => {
    load()
    const unsubscribe = subscribeToCriticalChanges(() => {
      liveLoad.current = true
      load()
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', load)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', load)
    }
  }, [load])

  const acknowledge = useCallback(
    (reportId: string) => {
      if (seen.current.has(reportId)) return
      seen.current.add(reportId)
      setFailed(false)
      setItems((current) => current.filter((item) => item.id !== reportId))
      acknowledgeCritical(reportId).catch(() => {
        seen.current.delete(reportId)
        setFailed(true)
        load()
      })
    },
    [load],
  )

  const open = useCallback(
    (reportId: string) => {
      acknowledge(reportId)
      navigate(`/admin/command/${reportId}`)
    },
    [acknowledge, navigate],
  )

  // Opening the report page (from anywhere) counts as seeing it.
  useEffect(() => {
    const id = pathname.match(REPORT_PATH)?.[1]
    if (id && items.some((item) => item.id === id)) acknowledge(id)
  }, [pathname, items, acknowledge])

  // Tab title with the count; the page's own title comes back afterwards.
  const count = items.length
  const baseTitle = useRef<string | null>(null)
  useEffect(() => {
    if (count > 0) {
      baseTitle.current ??= document.title
      document.title = t('admin.critical.tabTitle', { count })
    } else if (baseTitle.current !== null) {
      document.title = baseTitle.current
      baseTitle.current = null
    }
  }, [count, t])
  useEffect(
    () => () => {
      if (baseTitle.current !== null) document.title = baseTitle.current
    },
    [],
  )

  // Sound: on unless muted; plays only after a click or key press.
  const tone = useMemo(() => createAlarmTone(), [])
  const [soundOn, setSoundOn] = useState(readSoundSetting)
  const [unlocked, setUnlocked] = useState(false)

  const enable = useCallback(() => {
    void tone.unlock().then(setUnlocked)
  }, [tone])

  const toggleMute = useCallback(() => {
    const next = !soundOn
    saveSoundSetting(next)
    setSoundOn(next)
    if (next && !unlocked) enable()
  }, [soundOn, unlocked, enable])

  // Any first click or key press on the page also allows audio.
  useEffect(() => {
    if (unlocked || !soundOn || !tone.supported) return
    const onGesture = () => enable()
    document.addEventListener('pointerdown', onGesture, { once: true })
    document.addEventListener('keydown', onGesture, { once: true })
    return () => {
      document.removeEventListener('pointerdown', onGesture)
      document.removeEventListener('keydown', onGesture)
    }
  }, [unlocked, soundOn, tone, enable])

  useEffect(() => {
    if (count > 0 && soundOn && unlocked) tone.start()
    else tone.stop()
  }, [count, soundOn, unlocked, tone])
  useEffect(() => () => tone.stop(), [tone])

  const value = useMemo<CriticalAlertsState>(
    () => ({
      items,
      acknowledge,
      open,
      failed,
      sound: { supported: tone.supported, on: soundOn, unlocked, enable, toggleMute },
    }),
    [items, acknowledge, open, failed, tone, soundOn, unlocked, enable, toggleMute],
  )

  return <CriticalAlertsContext.Provider value={value}>{children}</CriticalAlertsContext.Provider>
}
