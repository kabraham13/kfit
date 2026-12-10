import { useEffect, useState } from 'react';
import { initDatabaseDefaults, db } from './db';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { WorkoutLogView } from './components/WorkoutLogView';
import { ExerciseLibraryView } from './components/ExerciseLibraryView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { InstallPwaBanner } from './components/InstallPwaBanner';
import { useRestTimer } from './hooks/useRestTimer';
import { ensureDriveSessionFresh } from './utils/googleDriveBackup';
import { todayISO } from './utils/date';
import { anchorHistory, pushAppState, resetToRootEntry } from './utils/navigation';
import { LogOut } from 'lucide-react';

export function App() {
  const [activeTab, setActiveTab] = useState<'workout' | 'library' | 'history' | 'settings'>('workout');
  const [selectedDate, setSelectedDate] = useState<string>(todayISO());
  const [selectedHistoryExerciseId, setSelectedHistoryExerciseId] = useState<string | null>(null);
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
    if (!window.history.state) anchorHistory('workout');
  }, []);

  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      if (!e.state || e.state.appRoot) {
        setShowExitModal(true);
        return;
      }
      if (activeTab !== 'workout') {
        setActiveTab('workout');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTab]);

  const handleGoToLog = () => {
    resetToRootEntry();
    setActiveTab('workout');
    setGoHomeSignal((n) => n + 1);
  };

  const handleGoHome = () => {
    handleGoToLog();
    setSelectedDate(todayISO());
  };

  const handleSelectTab = (tab: 'workout' | 'library' | 'history' | 'settings') => {
    if (tab === 'workout') {
      handleGoToLog();
      return;
    }
    pushAppState({ tab });
    setActiveTab(tab);
  };

  const handleSelectExerciseHistory = (exerciseId: string) => {
    setSelectedHistoryExerciseId(exerciseId);
    pushAppState({ tab: 'history' });
    setActiveTab('history');
  };

  return (
    <div className="min-h-screen bg-canvas text-zinc-100">
      <InstallPwaBanner />

      <Header
        activeTab={activeTab}
        setActiveTab={handleSelectTab}
        selectedDate={selectedDate}
        setSelectedDate={setSelectedDate}
        timerSecondsLeft={timerSecondsLeft}
        isTimerActive={isTimerActive}
        hideTimerBar={activeTab === 'workout' && isInExercise}
        onPauseToggleTimer={handlePauseToggleTimer}
        onCloseTimer={handleCloseTimer}
        onGoHome={handleGoHome}
      />

      <main>
        {activeTab === 'workout' && (
          <WorkoutLogView
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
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
            weightUnit={weightUnit}
            onSelectExerciseHistory={handleSelectExerciseHistory}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            initialExerciseId={selectedHistoryExerciseId}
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
                  pushAppState({ tab: 'workout' });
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

      <BottomNav activeTab={activeTab} setActiveTab={handleSelectTab} />
    </div>
  );
}
export default App;
