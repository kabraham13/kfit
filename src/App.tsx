import { useEffect, useRef, useState } from 'react';
import { initDatabaseDefaults, db } from './db';
import { Header } from './components/Header';
import { WorkoutLogView } from './components/WorkoutLogView';
import { ExerciseLibraryView } from './components/ExerciseLibraryView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { InstallPwaBanner } from './components/InstallPwaBanner';
import { useRestTimer } from './hooks/useRestTimer';
import { ensureDriveSessionFresh } from './utils/googleDriveBackup';
import { todayISO } from './utils/date';
import { anchorHistory, currentEntry, pushAppState, resetToRootEntry, restoreScroll, updateEntry } from './utils/navigation';
import { WorkoutSummary } from './components/WorkoutSummary';
import { RepeatWorkout } from './components/RepeatWorkout';
import { Toast, type ToastMessage } from './components/Toast';
import { undoRepeat, type CopiedWorkout } from './utils/repeatWorkout';
import { LogOut } from 'lucide-react';

export function App() {
  const [activeTab, setActiveTab] = useState(() => currentEntry().tab ?? 'workout');
  const [selectedDate, setSelectedDate] = useState(() => currentEntry().date ?? todayISO());
  const [selectedHistoryExerciseId, setSelectedHistoryExerciseId] = useState(() => currentEntry().historyExerciseId ?? null);
  const [sheet, setSheet] = useState(() => currentEntry().sheet);
  const [notice, setNotice] = useState<ToastMessage | null>(null);
  const resetDate = useRef<string | null>(null);
  const [goHomeSignal, setGoHomeSignal] = useState(0);
  const [isInExercise, setIsInExercise] = useState(false);

  const [showExitModal, setShowExitModal] = useState(false);

  // Settings
  const [weightUnit, setWeightUnit] = useState<'lbs' | 'kg'>('lbs');
  const [distanceUnit, setDistanceUnit] = useState<'miles' | 'km'>('miles');
  const [defaultTimerSec, setDefaultTimerSec] = useState<number>(90);

  const {
    secondsLeft: timerSecondsLeft,
    totalSeconds: totalTimerSeconds,
    isActive: isTimerActive,
    start: handleStartTimer,
    pauseToggle: handlePauseToggleTimer,
    reset: handleResetTimer,
    addSeconds: handleAddTimerSeconds,
    close: handleCloseTimer,
    finishedOwner,
    cancelForOwner,
  } = useRestTimer(defaultTimerSec);

  useEffect(() => {
    void (async () => {
      try {
        if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
          await navigator.storage.persist();
        }
      } catch {
        /* unsupported browser */
      }
    })();
  }, []);

  useEffect(() => {
    initDatabaseDefaults().then(async () => {
      const userSettings = await db.userSettings.get('default');
      if (userSettings) {
        setWeightUnit(userSettings.weightUnit || 'lbs');
        setDistanceUnit(userSettings.distanceUnit || 'miles');
        setDefaultTimerSec(userSettings.defaultRestTimerSeconds || 90);
      }
    });
  }, []);

  useEffect(() => {
    void ensureDriveSessionFresh();
    const onFocus = () => void ensureDriveSessionFresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    if (!window.history.state || currentEntry().appRoot) anchorHistory('workout', todayISO());
    window.history.scrollRestoration = 'manual';
    const handlePopState = (e: PopStateEvent) => {
      if (!e.state || e.state.appRoot) {
        setShowExitModal(true);
        return;
      }
      const entry = currentEntry();
      const date = resetDate.current ?? entry.date ?? todayISO();
      if (resetDate.current) updateEntry({ date, scrollY: 0 });
      const scrollY = resetDate.current ? 0 : entry.scrollY ?? 0;
      resetDate.current = null;
      setShowExitModal(false);
      setActiveTab(entry.tab ?? 'workout');
      setSelectedDate(date);
      setSheet(entry.sheet);
      if (entry.tab === 'history') setSelectedHistoryExerciseId(entry.historyExerciseId ?? null);
      requestAnimationFrame(() => restoreScroll(scrollY));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 6500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const selectDate = (date: string) => {
    updateEntry({ date });
    setSelectedDate(date);
    setNotice(null);
  };

  const goToLog = (date: string) => {
    if (resetToRootEntry()) resetDate.current = date;
    else selectDate(date);
    setActiveTab('workout');
    setGoHomeSignal((n) => n + 1);
    window.scrollTo(0, 0);
  };

  const handleGoToLog = () => goToLog(selectedDate);

  const handleSelectTab = (tab: 'workout' | 'library' | 'history' | 'settings') => {
    if (tab === 'workout') {
      handleGoToLog();
      return;
    }
    if (activeTab === tab) return;
    pushAppState({ tab, date: selectedDate, historyExerciseId: selectedHistoryExerciseId });
    setActiveTab(tab);
  };

  const handleSelectExerciseHistory = (exerciseId: string) => {
    setSelectedHistoryExerciseId(exerciseId);
    pushAppState({ tab: 'history', date: selectedDate, historyExerciseId: exerciseId });
    setActiveTab('history');
  };

  const openSheet = (next: 'repeat' | 'summary') => {
    if (next === 'summary' && selectedDate === todayISO()) handleCloseTimer();
    pushAppState({ tab: 'workout', date: selectedDate, sheet: next });
    setSheet(next);
  };

  const onRepeated = (copy: CopiedWorkout) => {
    window.history.back();
    setNotice({
      kind: 'undo', id: Date.now(), message: `Added ${copy.length} ${copy.length === 1 ? 'set' : 'sets'}`,
      onUndo: async () => {
        const undone = await undoRepeat(copy).catch(() => false);
        if (!undone) setNotice({ kind: 'info', id: Date.now(), message: 'Workout changed. Kept your sets.' });
      },
    });
  };

  return (
    <div className="min-h-screen bg-canvas text-zinc-100">
      <InstallPwaBanner />

      <Header
        activeTab={activeTab}
        setActiveTab={handleSelectTab}
        selectedDate={selectedDate}
        setSelectedDate={selectDate}
        timerSecondsLeft={timerSecondsLeft}
        isTimerActive={isTimerActive}
        hideTimerBar={activeTab === 'workout' && isInExercise}
        onPauseToggleTimer={handlePauseToggleTimer}
        onCloseTimer={handleCloseTimer}
        onGoHome={() => goToLog(todayISO())}
      />

      <main>
        {activeTab === 'workout' && (
          <WorkoutLogView
            selectedDate={selectedDate}
            onSelectDate={selectDate}
            onGoToLog={handleGoToLog}
            onFinishWorkout={() => openSheet('summary')}
            onRepeatWorkout={() => openSheet('repeat')}
            finishedRestOwner={finishedOwner}
            onCancelRestForOwner={cancelForOwner}
            onStartTimer={handleStartTimer}
            weightUnit={weightUnit}
            distanceUnit={distanceUnit}
            onSelectExerciseHistory={handleSelectExerciseHistory}
            timerSecondsLeft={timerSecondsLeft}
            totalTimerSeconds={totalTimerSeconds}
            isTimerActive={isTimerActive}
            onPauseToggleTimer={handlePauseToggleTimer}
            onResetTimer={handleResetTimer}
            onAddTimerSeconds={handleAddTimerSeconds}
            onCloseTimer={handleCloseTimer}
            goHomeSignal={goHomeSignal}
            onInExerciseChange={setIsInExercise}
          />
        )}

        {activeTab === 'library' && (
          <ExerciseLibraryView
            selectedDate={selectedDate}
            onOpenExercise={(exerciseId) => {
              pushAppState({ tab: 'workout', date: selectedDate, subViewType: 'in-exercise', exerciseId });
              setActiveTab('workout');
            }}
            weightUnit={weightUnit}
            onSelectExerciseHistory={handleSelectExerciseHistory}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            initialExerciseId={selectedHistoryExerciseId}
            onExerciseChange={(id) => {
              setSelectedHistoryExerciseId(id);
              updateEntry({ historyExerciseId: id });
            }}
            onOpenDate={(date) => {
              pushAppState({ tab: 'workout', date });
              setSelectedDate(date);
              setActiveTab('workout');
            }}
            weightUnit={weightUnit}
            distanceUnit={distanceUnit}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            weightUnit={weightUnit}
            setWeightUnit={setWeightUnit}
            distanceUnit={distanceUnit}
            setDistanceUnit={setDistanceUnit}
            defaultTimerSec={defaultTimerSec}
            setDefaultTimerSec={setDefaultTimerSec}
          />
        )}
      </main>

      {sheet === 'repeat' && (
        <RepeatWorkout date={selectedDate} onClose={() => window.history.back()} onRepeated={onRepeated} />
      )}
      {sheet === 'summary' && (
        <WorkoutSummary date={selectedDate} weightUnit={weightUnit} distanceUnit={distanceUnit}
          onClose={() => window.history.back()} />
      )}
      {activeTab === 'workout' && !isInExercise && !sheet && (
        <Toast toast={notice} onDismiss={() => setNotice(null)} />
      )}

      {showExitModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-surface border border-edge w-full max-w-xs rounded-xl p-5 space-y-4 text-center">
            <div className="w-10 h-10 rounded-lg bg-brand-500/15 text-brand-400 flex items-center justify-center mx-auto border border-brand-500/30">
              <LogOut className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-100">Leave kfit?</h3>
              <p className="text-zinc-500 text-xs mt-1">
                Your log is saved automatically.
              </p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => {
                  setShowExitModal(false);
                  window.history.back();
                }}
                className="flex-1 py-2 rounded-lg bg-card border border-edge text-zinc-400 hover:text-red-400 hover:border-red-500/40 font-medium text-xs transition"
              >
                Exit
              </button>
              <button
                onClick={() => {
                  setShowExitModal(false);
                  pushAppState({ tab: 'workout', date: selectedDate });
                }}
                autoFocus
                className="flex-1 py-2 rounded-lg bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-xs transition"
              >
                Stay
              </button>
            </div>
          </div>
        </div>
      )}


    </div>
  );
}
export default App;
