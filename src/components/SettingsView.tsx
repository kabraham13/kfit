import React, { useState, useEffect } from 'react';
import { db, UserSettings } from '../db';
import { parseAndImportWorkoutCSV, exportWorkoutCSV, CSVImportResult } from '../utils/csvHandler';
import { todayISO } from '../utils/date';
import { defaultPlatesFor, formatPlate } from '../utils/plates';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Upload,
  Download,
  Settings,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Cloud,
  CloudUpload,
  Unlink,
  Check,
  ChevronDown,
  Bell,
  Dumbbell,
  Link as LinkIcon,
} from 'lucide-react';
import {
  getStoredGDriveStatus,
  initiateGoogleDriveAuth,
  disconnectGoogleDrive,
  setAutoBackupEnabled,
  uploadBackupToGoogleDrive,
  GDRIVE_STATUS_EVENT,
  GoogleDriveStatus,
} from '../utils/googleDriveBackup';

function formatAgo(ms: number) {
  const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  return `${Math.round(secs / 86400)}d ago`;
}

const DriveDiagnostics: React.FC<{ status: GoogleDriveStatus }> = ({ status }) => {
  const [expanded, setExpanded] = useState(false);
  const diag = status.renewDiagnostic;
  if (!diag) return null;

  const waiting =
    status.nextRenewAttemptMs && status.nextRenewAttemptMs > Date.now()
      ? Math.round((status.nextRenewAttemptMs - Date.now()) / 1000)
      : 0;

  return (
    <div className="pt-1">
      <button
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full text-[11px] font-medium text-zinc-500 hover:text-zinc-300 flex items-center justify-center gap-1.5 transition"
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            diag.ok ? 'bg-emerald-500' : diag.transient ? 'bg-brand-500' : 'bg-red-500'
          }`}
        />
        <span>
          Session {diag.ok ? 'renewed' : 'renew failed'} {formatAgo(diag.at)}
        </span>
        <ChevronDown className={`w-3 h-3 transition ${expanded ? 'rotate-180' : ''}`} />
      </button>

      {expanded && (
        <div className="mt-2 p-3 rounded-lg bg-well border border-edge space-y-1.5 text-[11px] text-zinc-400 font-mono break-words">
          <div>
            <span className="text-zinc-500">outcome</span>{' '}
            <span
              className={
                diag.ok
                  ? 'text-emerald-400'
                  : diag.transient
                  ? 'text-brand-400'
                  : 'text-red-400'
              }
            >
              {diag.ok ? 'ok' : diag.transient ? 'transient' : 'needs re-auth'}
            </span>
          </div>
          <div>
            <span className="text-zinc-500">code</span>{' '}
            <span className="text-zinc-200">{diag.code}</span>
          </div>
          <div>
            <span className="text-zinc-500">detail</span>{' '}
            <span className="text-zinc-200">{diag.message}</span>
          </div>
          {!diag.ok && (
            <div>
              <span className="text-zinc-500">consecutive</span>{' '}
              <span className="text-zinc-200">{diag.consecutiveFailures}</span>
            </div>
          )}
          {waiting > 0 && (
            <div>
              <span className="text-zinc-500">retry in</span>{' '}
              <span className="text-zinc-200">{waiting}s</span>
            </div>
          )}
          <div>
            <span className="text-zinc-500">at</span>{' '}
            <span className="text-zinc-200">{new Date(diag.at).toLocaleString()}</span>
          </div>
        </div>
      )}
    </div>
  );
};

interface SettingsViewProps {
  weightUnit: 'lbs' | 'kg';
  setWeightUnit: (unit: 'lbs' | 'kg') => void;
  distanceUnit: 'miles' | 'km';
  setDistanceUnit: (unit: 'miles' | 'km') => void;
  defaultTimerSec: number;
  setDefaultTimerSec: (sec: number) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  weightUnit,
  setWeightUnit,
  distanceUnit,
  setDistanceUnit,
  defaultTimerSec,
  setDefaultTimerSec,
}) => {
  const [isImporting, setIsImporting] = useState(false);
  const settings = useLiveQuery(() => db.userSettings.get('default'));
  const [newPlate, setNewPlate] = useState('');

  const unitDefaults = defaultPlatesFor(weightUnit);
  const availablePlates = settings?.availablePlates?.length
    ? settings.availablePlates
    : unitDefaults.plates;
  const barWeight = settings?.defaultBarWeight ?? unitDefaults.bar;

  const updateSettings = async (patch: Partial<UserSettings>) => {
    await db.userSettings.update('default', patch);
  };

  const addPlate = async () => {
    const value = parseFloat(newPlate);
    if (!Number.isFinite(value) || value <= 0) return;
    if (availablePlates.includes(value)) {
      setNewPlate('');
      return;
    }
    await updateSettings({
      availablePlates: [...availablePlates, value].sort((a, b) => b - a),
    });
    setNewPlate('');
  };

  const removePlate = async (plate: number) => {
    await updateSettings({
      availablePlates: availablePlates.filter((p) => p !== plate),
    });
  };

  const [importResult, setImportResult] = useState<CSVImportResult | null>(null);

  const [gdriveStatus, setGdriveStatus] = useState<GoogleDriveStatus>(getStoredGDriveStatus());
  const [isDriveBackingUp, setIsDriveBackingUp] = useState(false);
  const [driveBackupSuccess, setDriveBackupSuccess] = useState<string | null>(null);
  const [driveBackupError, setDriveBackupError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => setGdriveStatus(getStoredGDriveStatus());
    refresh();
    window.addEventListener(GDRIVE_STATUS_EVENT, refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener(GDRIVE_STATUS_EVENT, refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setIsImporting(true);
    setImportResult(null);

    const reader = new FileReader();
    reader.onload = async (e) => {
      const csvText = e.target?.result as string;
      if (csvText) {
        const result = await parseAndImportWorkoutCSV(csvText);
        setImportResult(result);
      }
      setIsImporting(false);
    };
    reader.readAsText(file);
  };

  const handleExport = async () => {
    const csvContent = await exportWorkoutCSV();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `kfit_export_${todayISO()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const updateUnitSetting = async (unit: 'lbs' | 'kg') => {
    setWeightUnit(unit);
    await db.userSettings.update('default', { weightUnit: unit });
  };

  const updateDistanceUnitSetting = async (unit: 'miles' | 'km') => {
    setDistanceUnit(unit);
    await db.userSettings.update('default', { distanceUnit: unit });
  };

  const updateTimerSetting = async (sec: number) => {
    setDefaultTimerSec(sec);
    await db.userSettings.update('default', { defaultRestTimerSeconds: sec });
  };

  const handleConnectDrive = async () => {
    setDriveBackupError(null);
    try {
      await initiateGoogleDriveAuth();
      setGdriveStatus(getStoredGDriveStatus());
      setDriveBackupError(null);
    } catch (err: any) {
      setDriveBackupError(err.message || 'Failed to connect Google Drive.');
    }
  };

  const handleDisconnectDrive = () => {
    disconnectGoogleDrive();
    setGdriveStatus(getStoredGDriveStatus());
    setDriveBackupSuccess(null);
  };

  const handleToggleAutoBackup = (enabled: boolean) => {
    setAutoBackupEnabled(enabled);
    setGdriveStatus(getStoredGDriveStatus());
  };

  const handleBackupToDriveNow = async () => {
    setIsDriveBackingUp(true);
    setDriveBackupError(null);
    setDriveBackupSuccess(null);

    try {
      const res = await uploadBackupToGoogleDrive();
      setDriveBackupSuccess(`Uploaded ${res.filename} to kfit_backups.`);
      setGdriveStatus(getStoredGDriveStatus());
    } catch (err: any) {
      setDriveBackupError(err.message || 'Google Drive backup failed.');
    } finally {
      setIsDriveBackingUp(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 pb-28 space-y-5 animate-fade-in">
      <h1 className="page-title">Settings</h1>
      {/* Preferences Section */}
      <div className="bg-surface border border-edge rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2.5 pb-2 border-b border-edge">
          <Settings className="w-4 h-4 text-zinc-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Preferences</h3>
        </div>

        {/* Weight Unit */}
        <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-edge">
          <div>
            <div className="font-medium text-zinc-100 text-sm">Weight Unit</div>
            <div className="text-xs text-zinc-500">Default unit for weights and plates</div>
          </div>

          <div className="flex bg-well p-0.5 rounded-lg border border-edge shrink-0">
            <button
              onClick={() => updateUnitSetting('lbs')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                weightUnit === 'lbs'
                  ? 'bg-brand-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              lbs
            </button>
            <button
              onClick={() => updateUnitSetting('kg')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                weightUnit === 'kg'
                  ? 'bg-brand-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              kg
            </button>
          </div>
        </div>

        {/* Distance Unit */}
        <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-edge">
          <div>
            <div className="font-medium text-zinc-100 text-sm">Distance Unit</div>
            <div className="text-xs text-zinc-500">Used for cardio logging and history</div>
          </div>

          <div className="flex bg-well p-0.5 rounded-lg border border-edge shrink-0">
            <button
              onClick={() => updateDistanceUnitSetting('miles')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                distanceUnit === 'miles'
                  ? 'bg-brand-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              mi
            </button>
            <button
              onClick={() => updateDistanceUnitSetting('km')}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                distanceUnit === 'km'
                  ? 'bg-brand-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              km
            </button>
          </div>
        </div>

        {/* Default Rest Timer */}
        <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-edge">
          <div>
            <div className="font-medium text-zinc-100 text-sm">Default Rest Timer</div>
            <div className="text-xs text-zinc-500">Starts automatically on set completion</div>
          </div>

          <select
            value={defaultTimerSec}
            onChange={(e) => updateTimerSetting(Number(e.target.value))}
            aria-label="Default Rest Timer"
            className="bg-well border border-edge focus:border-brand-500 text-zinc-100 font-medium px-3 py-1.5 rounded-lg text-xs outline-none cursor-pointer"
          >
            <option value={60}>60s (1 min)</option>
            <option value={90}>90s (1.5 min)</option>
            <option value={120}>120s (2 min)</option>
            <option value={180}>180s (3 min)</option>
          </select>
        </div>
      </div>

      {/* Rest Timer Alerts */}
      <div className="bg-surface border border-edge rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2.5 pb-2 border-b border-edge">
          <Bell className="w-4 h-4 text-zinc-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Rest Timer Alerts</h3>
        </div>

        <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-edge">
          <div>
            <div className="font-medium text-zinc-100 text-sm">Chime</div>
            <div className="text-xs text-zinc-500">Play a sound when rest finishes</div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={settings?.soundEnabled !== false}
              onChange={(e) => void updateSettings({ soundEnabled: e.target.checked })}
              className="sr-only peer"
              aria-label="Timer chime"
            />
            <div className="w-10 h-5 bg-well border border-edge rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-zinc-300 peer-checked:after:bg-zinc-950 after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-brand-500 peer-checked:border-brand-500" />
          </label>
        </div>

        <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-edge">
          <div>
            <div className="font-medium text-zinc-100 text-sm">Vibration</div>
            <div className="text-xs text-zinc-500">Vibrate when rest finishes</div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={settings?.vibrationEnabled !== false}
              onChange={(e) => void updateSettings({ vibrationEnabled: e.target.checked })}
              className="sr-only peer"
              aria-label="Timer vibration"
            />
            <div className="w-10 h-5 bg-well border border-edge rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-zinc-300 peer-checked:after:bg-zinc-950 after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-brand-500 peer-checked:border-brand-500" />
          </label>
        </div>

        <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-edge">
          <div className="pr-2">
            <div className="font-medium text-zinc-100 text-sm">Chime with screen off</div>
            <div className="text-xs text-zinc-500 leading-relaxed mt-0.5">
              Keeps the chime reliable when the screen stays off. May dim music while
              resting; useful if your phone stays on vibrate.
            </div>
          </div>
          <label className="relative inline-flex items-center cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={settings?.keepAudioAliveInBackground === true}
              onChange={(e) =>
                void updateSettings({ keepAudioAliveInBackground: e.target.checked })
              }
              className="sr-only peer"
              aria-label="Chime with screen off"
            />
            <div className="w-10 h-5 bg-well border border-edge rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-zinc-300 peer-checked:after:bg-zinc-950 after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-brand-500 peer-checked:border-brand-500" />
          </label>
        </div>
      </div>

      {/* Barbell & Plates Section */}
      <div className="bg-surface border border-edge rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2.5 pb-2 border-b border-edge">
          <Dumbbell className="w-4 h-4 text-zinc-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Barbell & Plates</h3>
        </div>

        <div className="flex items-center justify-between gap-3 p-3 bg-card rounded-lg border border-edge">
          <div>
            <div className="font-medium text-zinc-100 text-sm">Default bar weight</div>
            <div className="text-xs text-zinc-500">
              Override per exercise via Edit (EZ bar, trap bar)
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={barWeight}
              onChange={(e) =>
                void updateSettings({ defaultBarWeight: parseFloat(e.target.value) || 0 })
              }
              aria-label="Default bar weight"
              className="w-16 bg-well border border-edge focus:border-brand-500 text-zinc-100 font-mono font-semibold text-center py-1.5 rounded-lg text-sm outline-none transition"
            />
            <span className="text-xs font-medium text-zinc-500">{weightUnit}</span>
          </div>
        </div>

        <div className="p-3 bg-card rounded-lg border border-edge space-y-3">
          <div>
            <div className="font-medium text-zinc-100 text-sm">Available plates</div>
            <div className="text-xs text-zinc-500">One side’s worth. Tap a plate to remove.</div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {availablePlates.length === 0 ? (
              <span className="text-xs text-zinc-500">
                No plates configured — breakdowns hidden.
              </span>
            ) : (
              availablePlates.map((plate) => (
                <button
                  key={plate}
                  onClick={() => void removePlate(plate)}
                  aria-label={`Remove ${formatPlate(plate)} ${weightUnit} plate`}
                  className="px-2.5 py-1 rounded-md bg-well border border-edge hover:border-red-500/50 hover:text-red-300 text-zinc-200 font-mono font-semibold text-xs transition"
                >
                  {formatPlate(plate)} ×
                </button>
              ))
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={newPlate}
              onChange={(e) => setNewPlate(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addPlate();
              }}
              placeholder={`Add plate (${weightUnit})`}
              aria-label="Add a plate size"
              className="flex-1 min-w-0 bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-mono text-sm px-3 py-2 rounded-lg outline-none transition"
            />
            <button
              onClick={() => void addPlate()}
              className="px-3.5 py-2 rounded-lg bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-xs transition shrink-0"
            >
              Add
            </button>
            <button
              onClick={() =>
                void updateSettings({
                  availablePlates: unitDefaults.plates,
                  defaultBarWeight: unitDefaults.bar,
                })
              }
              className="px-3 py-2 rounded-lg bg-well border border-edge text-zinc-400 hover:text-zinc-100 font-medium text-xs transition shrink-0"
            >
              Reset
            </button>
          </div>
        </div>
      </div>

      {/* Google Drive Backup */}
      <div className="bg-surface border border-edge rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-edge">
          <div className="flex items-center gap-2.5">
            <Cloud className="w-4 h-4 text-zinc-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Google Drive Backup</h3>
          </div>
          {gdriveStatus.isConnected && gdriveStatus.needsReauth ? (
            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md bg-brand-500/15 text-brand-400 border border-brand-500/30">
              Reconnect
            </span>
          ) : gdriveStatus.isConnected ? (
            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              Linked
            </span>
          ) : (
            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-md bg-card text-zinc-500 border border-edge">
              Not Linked
            </span>
          )}
        </div>

        {!gdriveStatus.isConnected ? (
          <div className="p-4 bg-card border border-edge rounded-lg text-center space-y-3">
            <p className="text-xs text-zinc-400 max-w-md mx-auto">
              Auto-sync CSV backups every 24h to a{' '}
              <span className="font-mono text-zinc-200">kfit_backups</span> folder in Google Drive.
            </p>
            <button
              onClick={handleConnectDrive}
              className="py-2.5 px-4 bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-xs rounded-lg inline-flex items-center justify-center gap-1.5 transition"
            >
              <LinkIcon className="w-3.5 h-3.5" />
              <span>Connect Google Drive</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {gdriveStatus.needsReauth && (
              <div className="p-3 bg-brand-500/10 border border-brand-500/30 rounded-lg space-y-2.5">
                <div className="flex items-start gap-2 text-xs text-brand-200">
                  <AlertCircle className="w-4 h-4 text-brand-400 shrink-0 mt-0.5" />
                  <span>
                    {gdriveStatus.lastError ||
                      'Google Drive access needs to be renewed. Backups are paused.'}
                  </span>
                </div>
                <button
                  onClick={handleConnectDrive}
                  className="w-full py-2 px-3 bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5 transition"
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                  <span>Reconnect Google Drive</span>
                </button>
              </div>
            )}

            {gdriveStatus.userEmail && (
              <div className="text-xs text-zinc-500 text-center">
                Signed in as <span className="text-zinc-200 font-medium">{gdriveStatus.userEmail}</span>
              </div>
            )}

            <div className="p-3 bg-card border border-edge rounded-lg flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-zinc-200">Automatic 24h backup</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">
                  Syncs once per day when you log a set
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={gdriveStatus.autoBackupEnabled}
                  onChange={(e) => handleToggleAutoBackup(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-10 h-5 bg-well border border-edge rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-zinc-300 peer-checked:after:bg-zinc-950 after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-brand-500 peer-checked:border-brand-500" />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                onClick={handleBackupToDriveNow}
                disabled={isDriveBackingUp}
                className="py-2.5 px-4 bg-brand-500 hover:bg-brand-400 text-zinc-950 font-semibold text-xs rounded-lg flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                {isDriveBackingUp ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CloudUpload className="w-3.5 h-3.5" />
                )}
                <span>{isDriveBackingUp ? 'Uploading...' : 'Backup Now'}</span>
              </button>

              <button
                onClick={handleDisconnectDrive}
                className="py-2.5 px-4 bg-card border border-edge hover:border-red-500/40 text-zinc-300 hover:text-red-400 font-medium text-xs rounded-lg flex items-center justify-center gap-1.5 transition"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </button>
            </div>

            {gdriveStatus.lastBackupTime && (
              <div className="text-[11px] text-zinc-500 text-center">
                Last backup:{' '}
                <span className="text-emerald-400 font-mono">{gdriveStatus.lastBackupTime}</span>
              </div>
            )}

            <DriveDiagnostics status={gdriveStatus} />
          </div>
        )}

        {driveBackupSuccess && (
          <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3 flex items-center gap-2 text-xs text-emerald-300">
            <Check className="w-4 h-4 shrink-0" />
            <span>{driveBackupSuccess}</span>
          </div>
        )}
        {driveBackupError && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 flex items-center gap-2 text-xs text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{driveBackupError}</span>
          </div>
        )}
      </div>

      {/* CSV Import / Export */}
      <div className="bg-surface border border-edge rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2.5 pb-2 border-b border-edge">
          <Upload className="w-4 h-4 text-zinc-400" />
          <h3 className="text-sm font-semibold text-zinc-100">CSV Import & Export</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="relative flex flex-col items-center justify-center p-4 rounded-lg bg-card border border-dashed border-zinc-700 hover:border-brand-500/60 cursor-pointer transition text-center">
            <input
              type="file"
              accept=".csv"
              onChange={handleFileUpload}
              className="absolute inset-0 opacity-0 cursor-pointer"
              disabled={isImporting}
            />
            {isImporting ? (
              <RefreshCw className="w-5 h-5 text-brand-400 animate-spin mb-1.5" />
            ) : (
              <Upload className="w-5 h-5 text-brand-400 mb-1.5" />
            )}
            <span className="font-semibold text-zinc-100 text-xs">
              {isImporting ? 'Importing...' : 'Import CSV'}
            </span>
            <span className="text-[11px] text-zinc-500 mt-0.5">Select .csv to restore</span>
          </label>

          <button
            onClick={handleExport}
            className="flex flex-col items-center justify-center p-4 rounded-lg bg-card border border-edge hover:border-zinc-700 transition text-center"
          >
            <Download className="w-5 h-5 text-emerald-400 mb-1.5" />
            <span className="font-semibold text-zinc-100 text-xs">Download CSV</span>
            <span className="text-[11px] text-zinc-500 mt-0.5">Save local backup</span>
          </button>
        </div>

        {importResult && (
          <div>
            {importResult.errors.length > 0 ? (
              <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-red-200 text-xs">Import Failed</h4>
                  <p className="text-xs text-red-300/80 mt-0.5">{importResult.errors.join(', ')}</p>
                </div>
              </div>
            ) : (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-3 flex items-start gap-2.5">
                <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <h4 className="font-semibold text-emerald-200 text-xs">Import Successful</h4>
                  <p className="text-xs text-emerald-300/80 mt-0.5">
                    Added <strong className="text-zinc-100">{importResult.setsImported} sets</strong> across{' '}
                    <strong className="text-zinc-100">{importResult.workoutsImported} days</strong>,{' '}
                    <strong className="text-zinc-100">{importResult.exercisesCreated} new exercises</strong>.
                    {importResult.notesImported > 0 && ` Recovered ${importResult.notesImported} notes.`}
                    {importResult.setsSkipped > 0 && ` ${importResult.setsSkipped} duplicate sets skipped.`}
                  </p>
                  {importResult.warnings.length > 0 && (
                    <p className="text-[11px] text-brand-300 mt-1.5">
                      {importResult.warnings.slice(0, 5).join(' ')}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Build Info */}
      <div className="text-center py-2 space-y-0.5">
        <div className="text-xs font-mono text-zinc-400">
          kfit{' '}
          <span className="text-brand-400">
            {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}
          </span>
        </div>
        <div className="text-[10px] font-mono text-zinc-600">
          Build {typeof __BUILD_TIME__ !== 'undefined' ? __BUILD_TIME__ : 'Latest'}
        </div>
      </div>
    </div>
  );
};
