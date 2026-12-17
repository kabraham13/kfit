import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, Check, Timer, Watch } from 'lucide-react';
import { db } from '../db';
import {
  playRestTimerChime,
  primeAudio,
  triggerTimerVibration,
} from '../utils/timer';

interface HoldStopwatchProps {
  onLogSeconds: (seconds: number) => Promise<void>;
}

const COUNTDOWN_PRESETS = [30, 45, 60, 90, 120];

/**
 * Built-in stopwatch & countdown timer for timed exercises (Plank, Dead Hang, etc.)
 * so lifters don't have to swap out to the phone clock app mid-set.
 */
export const HoldStopwatch: React.FC<HoldStopwatchProps> = ({ onLogSeconds }) => {
  const [mode, setMode] = useState<'stopwatch' | 'countdown'>('stopwatch');
  const [targetSeconds, setTargetSeconds] = useState<number>(60);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [justFinished, setJustFinished] = useState<boolean>(false);
  const [isLogging, setIsLogging] = useState(false);
  const [logError, setLogError] = useState(false);

  const startedAtRef = useRef<number | null>(null);
  const accumulatedMsRef = useRef<number>(0);
  const finishedRef = useRef<boolean>(false);
  const loggingRef = useRef(false);

  useEffect(() => {
    if (!isRunning) return;

    const tick = () => {
      if (startedAtRef.current === null) return;
      const total = accumulatedMsRef.current + (Date.now() - startedAtRef.current);

      if (mode === 'countdown') {
        const targetMs = targetSeconds * 1000;
        if (total >= targetMs) {
          setElapsedMs(targetMs);
          accumulatedMsRef.current = targetMs;
          startedAtRef.current = null;
          setIsRunning(false);
          if (!finishedRef.current) {
            finishedRef.current = true;
            setJustFinished(true);
            void (async () => {
              const s = await db.userSettings.get('default');
              if (s?.soundEnabled !== false) void playRestTimerChime();
              if (s?.vibrationEnabled !== false) triggerTimerVibration();
            })();
          }
          return;
        }
      }
      setElapsedMs(total);
    };

    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
  }, [isRunning, mode, targetSeconds]);

  const handleToggle = () => {
    if (isRunning) {
      if (startedAtRef.current !== null) {
        accumulatedMsRef.current += Date.now() - startedAtRef.current;
        if (mode === 'countdown') {
          accumulatedMsRef.current = Math.min(accumulatedMsRef.current, targetSeconds * 1000);
        }
        setElapsedMs(accumulatedMsRef.current);
        startedAtRef.current = null;
      }
      setIsRunning(false);
    } else {
      primeAudio();
      if (mode === 'countdown' && elapsedMs >= targetSeconds * 1000) {
        accumulatedMsRef.current = 0;
        setElapsedMs(0);
      }
      finishedRef.current = false;
      setJustFinished(false);
      startedAtRef.current = Date.now();
      setIsRunning(true);
    }
  };

  const handleReset = () => {
    setIsRunning(false);
    startedAtRef.current = null;
    accumulatedMsRef.current = 0;
    finishedRef.current = false;
    setJustFinished(false);
    setElapsedMs(0);
    setLogError(false);
  };

  const handleSwitchMode = (nextMode: 'stopwatch' | 'countdown') => {
    if (nextMode === mode) return;
    handleReset();
    setMode(nextMode);
  };

  const elapsedSeconds = Math.round(elapsedMs / 1000);
  const displayMs =
    mode === 'countdown'
      ? Math.max(0, targetSeconds * 1000 - elapsedMs)
      : elapsedMs;
  const displayWholeSec = Math.floor(displayMs / 1000);
  const displayTenths = Math.floor((displayMs % 1000) / 100);
  const mins = Math.floor(displayWholeSec / 60);
  const secs = displayWholeSec % 60;
  const formattedClock =
    mins > 0
      ? `${mins}:${String(secs).padStart(2, '0')}.${displayTenths}`
      : `${secs}.${displayTenths}s`;

  const progressPct =
    mode === 'countdown' && targetSeconds > 0
      ? Math.min(100, (elapsedMs / (targetSeconds * 1000)) * 100)
      : 0;

  const handleLog = async () => {
    if (loggingRef.current) return;
    const startedAt = startedAtRef.current;
    const elapsed = accumulatedMsRef.current + (startedAt === null ? 0 : Date.now() - startedAt);
    if (elapsed < 500) return;
    const holdMs = mode === 'countdown' ? Math.min(elapsed, targetSeconds * 1000) : elapsed;
    loggingRef.current = true;
    setIsLogging(true);
    setLogError(false);
    startedAtRef.current = null;
    accumulatedMsRef.current = holdMs;
    setElapsedMs(holdMs);
    setIsRunning(false);

    try {
      await onLogSeconds(Math.round(holdMs / 1000));
      handleReset();
    } catch {
      setLogError(true);
    } finally {
      loggingRef.current = false;
      setIsLogging(false);
    }
  };

  return (
    <div
      className={`bg-surface border rounded-xl p-4 mb-4 transition ${
        justFinished ? 'border-emerald-500/60' : 'border-edge'
      }`}
    >
      {/* Mode switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="inline-flex bg-well border border-edge rounded-lg p-0.5">
          <button
            type="button"
            disabled={isLogging}
            onClick={() => handleSwitchMode('stopwatch')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
              mode === 'stopwatch'
                ? 'bg-card text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Watch className="w-3.5 h-3.5" />
            <span>Stopwatch</span>
          </button>
          <button
            type="button"
            disabled={isLogging}
            onClick={() => handleSwitchMode('countdown')}
            className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition ${
              mode === 'countdown'
                ? 'bg-card text-zinc-100'
                : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <Timer className="w-3.5 h-3.5" />
            <span>Countdown</span>
          </button>
        </div>

        {mode === 'countdown' && (
          <div className="flex items-center gap-1">
            {COUNTDOWN_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isLogging}
                onClick={() => {
                  handleReset();
                  setTargetSeconds(preset);
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-medium transition ${
                  targetSeconds === preset
                    ? 'bg-brand-500/15 text-brand-400 border border-brand-500/40'
                    : 'text-zinc-500 hover:text-zinc-300 bg-well border border-edge'
                }`}
              >
                {preset}s
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Countdown progress track */}
      {mode === 'countdown' && (
        <div className="w-full h-1 bg-well rounded-full overflow-hidden mb-3">
          <div
            className={`h-full transition-all duration-100 ${
              justFinished ? 'bg-emerald-500' : 'bg-brand-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Clock + Controls */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <div
            className={`text-3xl font-bold font-mono tracking-tight ${
              justFinished
                ? 'text-emerald-400'
                : isRunning
                ? 'text-brand-400'
                : 'text-zinc-100'
            }`}
          >
            {formattedClock}
          </div>
          <div className="text-[11px] text-zinc-500 mt-0.5">
            {justFinished
              ? 'Target reached'
              : mode === 'stopwatch'
              ? 'Hold stopwatch'
              : `${elapsedSeconds}s / ${targetSeconds}s elapsed`}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {elapsedMs > 0 && (
            <button
              type="button"
              disabled={isLogging}
              onClick={handleReset}
              aria-label="Reset hold timer"
              className="p-2.5 rounded-lg bg-card border border-edge text-zinc-400 hover:text-zinc-100 transition"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            disabled={isLogging}
            onClick={handleToggle}
            className={`px-3.5 py-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              isRunning
                ? 'bg-card border border-brand-500/40 text-brand-400 hover:bg-cardHover'
                : 'bg-brand-500 hover:bg-brand-400 text-zinc-950'
            }`}
          >
            {isRunning ? (
              <>
                <Pause className="w-4 h-4" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>{elapsedMs > 0 && !justFinished ? 'Resume' : 'Start'}</span>
              </>
            )}
          </button>

          {elapsedSeconds > 0 && (
            <button
              type="button"
              disabled={isLogging}
              onClick={handleLog}
              aria-label={`Log ${elapsedSeconds} seconds`}
              className="px-3 py-2.5 rounded-lg bg-brand-500 hover:bg-brand-400 text-zinc-950 text-xs font-semibold flex items-center gap-1 disabled:opacity-60 transition"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span className="whitespace-nowrap">{isLogging ? 'Saving…' : `Log ${elapsedSeconds}s`}</span>
            </button>
          )}
        </div>
      </div>
      {logError && <p role="alert" className="mt-2 text-xs text-red-300">Couldn’t save the hold. Tap Log to retry.</p>}
    </div>
  );
};
