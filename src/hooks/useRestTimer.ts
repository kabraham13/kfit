import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import {
  cancelServiceWorkerTimer,
  clearTimerNotification,
  playRestTimerChime,
  primeAudio,
  requestNotificationPermission,
  scheduleServiceWorkerTimer,
  showOngoingTimerNotification,
  showTimerNotification,
  primeBackgroundKeepAlive,
  startBackgroundKeepAlive,
  stopBackgroundKeepAlive,
  triggerTimerVibration,
} from '../utils/timer';

const STORAGE_KEY = 'kfit.restTimer';

export interface RestTimerOwner {
  date: string;
  exerciseId: string;
  setId: number;
}

interface PersistedTimer {
  total: number;
  /** Epoch ms the timer fires at. Null while paused. */
  endsAt: number | null;
  /** Seconds remaining while paused. Null while running. */
  remaining: number | null;
  fired: boolean;
  owner?: RestTimerOwner;
}

function readPersisted(): PersistedTimer | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PersistedTimer) : null;
  } catch {
    return null;
  }
}

function writePersisted(state: PersistedTimer | null) {
  try {
    if (state) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable — timer still works for this session */
  }
}

export function useRestTimer(defaultTimerSec: number) {
  // Read straight from the database rather than through props: the alert fires
  // from callbacks and a service-worker message, and a stale copy of these
  // would mean chiming after the user had switched the sound off.
  const settings = useLiveQuery(() => db.userSettings.get('default'));
  const soundEnabled = settings?.soundEnabled !== false;
  const vibrationEnabled = settings?.vibrationEnabled !== false;
  const keepAudioAlive = settings?.keepAudioAliveInBackground === true;

  // Callbacks below are memoised, so the live values are mirrored into refs to
  // avoid rebuilding the whole timer every time settings load.
  const prefsRef = useRef({ sound: soundEnabled, vibration: vibrationEnabled, keepAudioAlive });
  prefsRef.current = { sound: soundEnabled, vibration: vibrationEnabled, keepAudioAlive };

  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [totalSeconds, setTotalSeconds] = useState<number>(defaultTimerSec);
  const [isActive, setIsActive] = useState<boolean>(false);
  const [finishedOwner, setFinishedOwner] = useState<RestTimerOwner | null>(null);

  // Deadline is the source of truth: the countdown is computed from the wall
  // clock, so a frozen/throttled background tab still shows the correct time
  // the moment it is resumed.
  const endsAtRef = useRef<number | null>(null);
  const firedRef = useRef<boolean>(false);
  const totalRef = useRef<number>(defaultTimerSec);
  const ownerRef = useRef<RestTimerOwner | null>(null);
  // Last value pushed to the ongoing notification, so we re-post every 15s
  // rather than every 1s to prevent Chrome from rate-limiting background IPC.
  const lastNotifiedSecondRef = useRef<number | null>(null);

  const persist = useCallback((remaining: number | null) => {
    writePersisted({
      total: totalRef.current,
      endsAt: endsAtRef.current,
      remaining,
      fired: firedRef.current,
      owner: ownerRef.current ?? undefined,
    });
  }, []);

  const fireAlert = useCallback(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    const { sound, vibration } = prefsRef.current;

    if (sound) {
      primeAudio();
      void playRestTimerChime();
    }
    if (vibration) triggerTimerVibration();
    void showTimerNotification('Rest Timer Complete! 🔔', 'Time for your next set!', {
      sound,
      vibration,
    });
    stopBackgroundKeepAlive();
  }, []);

  /** Recompute the display from the deadline; fire the alert if we passed it. */
  const sync = useCallback(() => {
    const endsAt = endsAtRef.current;
    if (endsAt === null) return;
    const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));

    if (remaining === 0) {
      fireAlert();
      setFinishedOwner(ownerRef.current);
      ownerRef.current = null;
      setIsActive(false);
      endsAtRef.current = null;
      lastNotifiedSecondRef.current = null;
      void cancelServiceWorkerTimer();
      // Clear rather than parking at 0:00 — a finished timer offering "Resume"
      // and "Stop" is just clutter above the log. The chime, vibration and
      // notification have already fired.
      setSecondsLeft(null);
      writePersisted(null);
      return;
    }

    setSecondsLeft(remaining);

    // Keep the lock-screen countdown current while the app is in the
    // background with 1-second granularity. Service Worker (sw-notifications.js)
    // holds the standalone SCHEDULE_REST_TIMER timeout, ensuring the completion chime
    // and vibration fire at 0:00 even if Chrome throttles background notification updates.
    if (document.hidden && remaining > 0 && remaining !== lastNotifiedSecondRef.current) {
      lastNotifiedSecondRef.current = remaining;
      void showOngoingTimerNotification(remaining);
    }
  }, [fireAlert]);

  // Restore an in-flight timer after a reload or an app cold start.
  useEffect(() => {
    const saved = readPersisted();
    if (!saved) return;

    totalRef.current = saved.total;
    setTotalSeconds(saved.total);
    firedRef.current = saved.fired;

    if (saved.endsAt !== null) {
      const remaining = Math.ceil((saved.endsAt - Date.now()) / 1000);
      if (remaining > 0) {
        endsAtRef.current = saved.endsAt;
        ownerRef.current = saved.owner ?? null;
        setSecondsLeft(remaining);
        setIsActive(true);
        void scheduleServiceWorkerTimer(saved.endsAt, prefsRef.current);
        return;
      }
      // Expired while we were away — a finished timer is not shown at all.
      writePersisted(null);
      return;
    }

    if (saved.remaining !== null) {
      ownerRef.current = saved.owner ?? null;
      setSecondsLeft(saved.remaining);
    }
  }, []);

  // Ticking only drives the display. A throttled tick is harmless because each
  // tick recomputes from the deadline rather than decrementing a counter.
  useEffect(() => {
    if (!isActive || endsAtRef.current === null) return;
    sync();
    const id = setInterval(sync, 250);
    return () => clearInterval(id);
  }, [isActive, sync]);

  // The decisive fix for "the timer died while I was in another app": re-sync
  // the instant the page becomes visible again, and on the events Android/iOS
  // fire when returning to a backgrounded PWA.
  useEffect(() => {
    const onWake = () => {
      if (endsAtRef.current !== null) sync();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        // Post the countdown immediately on leaving, so it is on the lock
        // screen right away rather than up to a second later.
        if (endsAtRef.current !== null) {
          const rem = Math.max(0, Math.ceil((endsAtRef.current - Date.now()) / 1000));
          lastNotifiedSecondRef.current = rem;
          void showOngoingTimerNotification(rem);

          // Only now is the keep-alive worth its cost. While the app is on
          // screen the page is not frozen and the chime works without it, so
          // holding audio focus then would dim the user's music for nothing.
          if (prefsRef.current.keepAudioAlive) startBackgroundKeepAlive();
        }
        return;
      }
      // Back in the app — the overlay takes over, so retire the notification.
      lastNotifiedSecondRef.current = null;
      stopBackgroundKeepAlive();
      void clearTimerNotification();
      onWake();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    window.addEventListener('resume', onWake);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
      window.removeEventListener('resume', onWake);
    };
  }, [sync]);

  // The service worker owns the deadline once the page is throttled, so let it
  // wake us at 0:00 rather than waiting for the next tick that may never come.
  // `sync` handles the rest — it recomputes from the deadline and is idempotent.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'REST_TIMER_COMPLETE') sync();
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [sync]);

  const start = useCallback(
    (sec?: number, owner?: RestTimerOwner) => {
      const duration = sec ?? defaultTimerSec;
      if (duration <= 0) return;
      const endsAt = Date.now() + duration * 1000;

      // Both of these need the user gesture that got us here: audio must be
      // unlocked before it can play from the background, and Android only shows
      // the permission prompt in response to a tap.
      primeAudio();
      void requestNotificationPermission();

      totalRef.current = duration;
      firedRef.current = false;
      endsAtRef.current = endsAt;
      ownerRef.current = owner ?? null;
      setFinishedOwner(null);

      setTotalSeconds(duration);
      setSecondsLeft(duration);
      setIsActive(true);
      if (prefsRef.current.keepAudioAlive) primeBackgroundKeepAlive();
      void scheduleServiceWorkerTimer(endsAt, prefsRef.current);
      persist(null);
    },
    [defaultTimerSec, persist]
  );

  const pauseToggle = useCallback(() => {
    if (isActive) {
      const remaining =
        endsAtRef.current !== null
          ? Math.max(0, Math.ceil((endsAtRef.current - Date.now()) / 1000))
          : secondsLeft ?? 0;
      if (remaining === 0) {
        sync();
        return;
      }
      endsAtRef.current = null;
      setSecondsLeft(remaining);
      setIsActive(false);
      stopBackgroundKeepAlive();
      void cancelServiceWorkerTimer();
      persist(remaining);
      lastNotifiedSecondRef.current = null;
      if (document.hidden) void showOngoingTimerNotification(remaining, true);
      else void clearTimerNotification();
    } else {
      const remaining = secondsLeft ?? totalRef.current;
      if (remaining <= 0) return;
      const endsAt = Date.now() + remaining * 1000;
      firedRef.current = false;
      endsAtRef.current = endsAt;
      setIsActive(true);
      primeAudio();
      if (prefsRef.current.keepAudioAlive) primeBackgroundKeepAlive();
      void scheduleServiceWorkerTimer(endsAt, prefsRef.current);
      persist(null);
    }
  }, [isActive, secondsLeft, persist, sync]);

  const reset = useCallback(() => {
    const endsAt = Date.now() + totalRef.current * 1000;
    firedRef.current = false;
    endsAtRef.current = endsAt;
    setSecondsLeft(totalRef.current);
    setIsActive(true);
    primeAudio();
    if (prefsRef.current.keepAudioAlive) primeBackgroundKeepAlive();
    void scheduleServiceWorkerTimer(endsAt, prefsRef.current);
    persist(null);
  }, [persist]);

  const addSeconds = useCallback(
    (sec: number) => {
      if (secondsLeft === null) return;
      const updated = Math.max(0, secondsLeft + sec);
      totalRef.current = Math.max(totalRef.current, updated);
      setTotalSeconds(totalRef.current);
      setSecondsLeft(updated);

      if (isActive) {
        if (updated === 0) ownerRef.current = null;
        firedRef.current = updated > 0 ? false : firedRef.current;
        const endsAt = Date.now() + updated * 1000;
        endsAtRef.current = endsAt;
        void scheduleServiceWorkerTimer(endsAt, prefsRef.current);
        persist(null);
      } else {
        persist(updated);
      }
    },
    [secondsLeft, isActive, persist]
  );

  const close = useCallback(() => {
    endsAtRef.current = null;
    ownerRef.current = null;
    setFinishedOwner(null);
    firedRef.current = false;
    lastNotifiedSecondRef.current = null;
    setIsActive(false);
    setSecondsLeft(null);
    stopBackgroundKeepAlive();
    void cancelServiceWorkerTimer();
    void clearTimerNotification();
    writePersisted(null);
  }, []);

  const cancelForOwner = useCallback((owner: RestTimerOwner) => {
    const current = ownerRef.current;
    if (current?.setId === owner.setId && current.date === owner.date && current.exerciseId === owner.exerciseId) {
      close();
    }
  }, [close]);

  // Keep the restored default in sync if settings load after mount.
  useEffect(() => {
    if (secondsLeft === null && !isActive) {
      totalRef.current = defaultTimerSec;
      setTotalSeconds(defaultTimerSec);
    }
  }, [defaultTimerSec]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    secondsLeft,
    totalSeconds,
    isActive,
    finishedOwner,
    start,
    pauseToggle,
    reset,
    addSeconds,
    close,
    cancelForOwner,
  };
}
