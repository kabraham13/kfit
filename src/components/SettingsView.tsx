import React, { useState, useEffect, useRef } from 'react';
import { db, UserSettings } from '../db';
import { parseAndImportWorkoutCSV, exportWorkoutCSV, CSVImportResult } from '../utils/csvHandler';
import { todayISO } from '../utils/date';
import { defaultPlatesFor } from '../utils/plates';
import { changeUnits, convertDistance, convertWeight, formatMeasurement, type UnitChange } from '../utils/units';
import { exportDataBackup, parseDataBackup, restoreDataBackup, type DataBackup } from '../utils/dataBackup';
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

type Confirmation =
  | { type: 'units'; change: UnitChange }
  | { type: 'restore'; backup: DataBackup; filename: string }
  | { type: 'starter' };

function downloadFile(content: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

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
  weightUnit: appWeightUnit,
  setWeightUnit,
  distanceUnit: appDistanceUnit,
  setDistanceUnit,
  defaultTimerSec,
  setDefaultTimerSec,
}) => {
  const [isImporting, setIsImporting] = useState(false);
  const settings = useLiveQuery(() => db.userSettings.get('default'));
  const [newPlate, setNewPlate] = useState('');
  const [barDraft, setBarDraft] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [isReadingBackup, setIsReadingBackup] = useState(false);
  const [dataNotice, setDataNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const weightUnit = settings?.weightUnit ?? appWeightUnit;
  const distanceUnit = settings?.distanceUnit ?? appDistanceUnit;
  const unitDefaults = defaultPlatesFor(weightUnit);
  const availablePlates = settings?.availablePlates ?? unitDefaults.plates;
  const barWeight = settings?.defaultBarWeight ?? unitDefaults.bar;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (confirmation && dialog && !dialog.open) dialog.showModal();
    if (!confirmation && dialog?.open) dialog.close();
  }, [confirmation]);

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

  const saveBarWeight = async () => {
    if (barDraft !== null && barDraft.trim() && barDraft !== formatMeasurement(barWeight)) {
      const value = Number(barDraft);
      if (Number.isFinite(value) && value >= 0) await updateSettings({ defaultBarWeight: value });
    }
    setBarDraft(null);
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
    event.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setImportResult(null);
    try {
      setImportResult(await parseAndImportWorkoutCSV(await file.text()));
    } catch (error) {
      setDataNotice({ text: error instanceof Error ? error.message : 'Could not read the CSV.', error: true });
    } finally {
      setIsImporting(false);
    }
  };

  const handleExport = async () => {
    setDataNotice(null);
    try {
      downloadFile(await exportWorkoutCSV(), 'text/csv;charset=utf-8', `kfit_export_${todayISO()}.csv`);
    } catch {
      setDataNotice({ text: 'Could not export the CSV.', error: true });
    }
  };

  const handleBackupDownload = async () => {
    setDataNotice(null);
    try {
      downloadFile(await exportDataBackup(), 'application/json', `kfit_backup_${todayISO()}.json`);
    } catch {
      setDataNotice({ text: 'Could not download the backup.', error: true });
    }
  };

  const handleBackupFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsReadingBackup(true);
    setDataNotice(null);
    try {
      setConfirmation({ type: 'restore', backup: parseDataBackup(await file.text()), filename: file.name });
    } catch (error) {
      setDataNotice({ text: error instanceof Error ? error.message : 'Could not read the backup.', error: true });
    } finally {
      setIsReadingBackup(false);
    }
  };

  const confirmChange = async (mode: 'convert' | 'relabel' = 'convert') => {
    if (!confirmation || isApplying) return;
    setIsApplying(true);
    setDataNotice(null);
    try {
      if (confirmation.type === 'units') {
        const { change } = confirmation;
        await changeUnits(change, mode);
        if (change.field === 'weightUnit') setWeightUnit(change.to);
        else setDistanceUnit(change.to);
        setDataNotice({ text: `Saved ${change.to} as the ${change.field === 'weightUnit' ? 'weight' : 'distance'} unit.` });
      } else if (confirmation.type === 'restore') {
        const restored = await restoreDataBackup(confirmation.backup);
        setWeightUnit(restored.weightUnit);
        setDistanceUnit(restored.distanceUnit);
        setDefaultTimerSec(restored.defaultRestTimerSeconds);
        setImportResult(null);
        setDataNotice({ text: 'Backup restored.' });
      } else {
        const { importStarterHistory } = await import('../db/starterHistory');
        const added = await importStarterHistory();
        setDataNotice({ text: added ? `Added ${added} starter sets.` : 'Starter history is already on this device.' });
      }
    } catch (error) {
      setDataNotice({ text: error instanceof Error ? error.message : 'Could not save the change.', error: true });
    } finally {
      setIsApplying(false);
      setConfirmation(null);
    }
  };

  const requestWeightUnit = (to: 'lbs' | 'kg') => {
    if (to !== weightUnit) setConfirmation({ type: 'units', change: { field: 'weightUnit', from: weightUnit, to } });
  };

  const requestDistanceUnit = (to: 'miles' | 'km') => {
    if (to !== distanceUnit) setConfirmation({ type: 'units', change: { field: 'distanceUnit', from: distanceUnit, to } });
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
    } catch (error) {
      setDriveBackupError(error instanceof Error ? error.message : 'Failed to connect Google Drive.');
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
    } catch (error) {
      setDriveBackupError(error instanceof Error ? error.message : 'Google Drive backup failed.');
    } finally {
      setIsDriveBackingUp(false);
    }
  };

  const unitChange = confirmation?.type === 'units' ? confirmation.change : null;
  const example = unitChange?.field === 'weightUnit' ? 100 : 5;
  const convertedExample = unitChange?.field === 'weightUnit'
    ? convertWeight(example, unitChange.from, unitChange.to)
    : unitChange && convertDistance(example, unitChange.from, unitChange.to);
  const dialogTitle = unitChange
    ? `Change ${unitChange.field === 'weightUnit' ? 'weight' : 'distance'} unit to ${unitChange.to}?`
    : confirmation?.type === 'restore' ? 'Restore this backup?' : 'Add starter history?';

  return (
    <div className="max-w-3xl mx-auto px-4 py-4 pb-28 space-y-5 animate-fade-in">
      <h1 className="page-title">Settings</h1>
      {dataNotice && (
        <p
          role={dataNotice.error ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-sm ${dataNotice.error
            ? 'border-red-500/30 bg-red-500/10 text-red-200'
            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'}`}
        >
          {dataNotice.text}
        </p>
      )}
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
              onClick={() => requestWeightUnit('lbs')}
              aria-pressed={weightUnit === 'lbs'}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                weightUnit === 'lbs'
                  ? 'bg-brand-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              lbs
            </button>
            <button
              onClick={() => requestWeightUnit('kg')}
              aria-pressed={weightUnit === 'kg'}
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
              onClick={() => requestDistanceUnit('miles')}
              aria-pressed={distanceUnit === 'miles'}
              className={`px-3 py-1 rounded-md text-xs font-semibold transition ${
                distanceUnit === 'miles'
                  ? 'bg-brand-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              mi
            </button>
            <button
              onClick={() => requestDistanceUnit('km')}
              aria-pressed={distanceUnit === 'km'}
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
              step="any"
              min="0"
              value={barDraft ?? formatMeasurement(barWeight)}
              onChange={(e) => setBarDraft(e.target.value)}
              onBlur={() => void saveBarWeight()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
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
                  aria-label={`Remove ${formatMeasurement(plate)} ${weightUnit} plate`}
                  className="px-2.5 py-1 rounded-md bg-well border border-edge hover:border-red-500/50 hover:text-red-300 text-zinc-200 font-mono font-semibold text-xs transition"
                >
                  {formatMeasurement(plate)} ×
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

      <section className="bg-surface border border-edge rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2.5 pb-2 border-b border-edge">
          <Download className="w-4 h-4 text-zinc-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Full Backup</h3>
        </div>
        <p className="text-xs text-zinc-400">
          Save your workout history, exercise library, favorites, notes, and preferences in one JSON file.
          You can restore files downloaded from Google Drive here as well.
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleBackupDownload()}
            className="px-3 py-3 rounded-lg bg-card border border-edge hover:border-brand-500/60 text-zinc-100 font-semibold text-xs transition"
          >
            Download backup
          </button>
          <label className="relative flex items-center justify-center px-3 py-3 rounded-lg bg-card border border-dashed border-zinc-700 hover:border-brand-500/60 focus-within:border-brand-400 cursor-pointer transition text-zinc-100 font-semibold text-xs">
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => void handleBackupFile(event)}
              className="absolute inset-0 opacity-0 cursor-pointer"
              disabled={isReadingBackup || isApplying || isImporting}
            />
            {isReadingBackup ? 'Reading backup…' : 'Restore backup'}
          </label>
        </div>
      </section>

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
              disabled={isImporting || isApplying || isReadingBackup}
            />
            {isImporting ? (
              <RefreshCw className="w-5 h-5 text-brand-400 animate-spin mb-1.5" />
            ) : (
              <Upload className="w-5 h-5 text-brand-400 mb-1.5" />
            )}
            <span className="font-semibold text-zinc-100 text-xs">
              {isImporting ? 'Importing...' : 'Import CSV'}
            </span>
            <span className="text-[11px] text-zinc-500 mt-0.5">Add workouts from a .csv</span>
          </label>

          <button
            onClick={handleExport}
            className="flex flex-col items-center justify-center p-4 rounded-lg bg-card border border-edge hover:border-zinc-700 transition text-center"
          >
            <Download className="w-5 h-5 text-emerald-400 mb-1.5" />
            <span className="font-semibold text-zinc-100 text-xs">Download CSV</span>
            <span className="text-[11px] text-zinc-500 mt-0.5">Open in a spreadsheet</span>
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

      <section className="bg-surface border border-edge rounded-xl p-4 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-100">Starter History</h3>
        <p className="text-xs text-zinc-400">
          {settings?.hasImportedStarterHistory
            ? 'Starter workout history has been imported.'
            : 'Add the bundled workout history to your log. Existing sets stay in place.'}
        </p>
        {!settings?.hasImportedStarterHistory && (
          <button
            type="button"
            onClick={() => setConfirmation({ type: 'starter' })}
            disabled={!settings || isImporting || isApplying || isReadingBackup}
            className="px-3 py-2 rounded-lg bg-card border border-edge hover:border-brand-500/60 text-zinc-100 font-semibold text-xs transition disabled:opacity-50"
          >
            Add starter history
          </button>
        )}
      </section>

      <dialog
        ref={dialogRef}
        aria-labelledby="settings-confirmation-title"
        aria-describedby="settings-confirmation-detail"
        onCancel={(event) => {
          event.preventDefault();
          if (!isApplying) setConfirmation(null);
        }}
        className="w-[calc(100%-2rem)] max-w-sm rounded-xl bg-surface border border-edge p-5 text-zinc-100 backdrop:bg-black/70"
      >
        <div className="space-y-4">
          <h3 id="settings-confirmation-title" className="font-semibold">{dialogTitle}</h3>
          <div id="settings-confirmation-detail" className="space-y-2 text-sm text-zinc-300">
            {unitChange && (
              <>
                <p>
                  {example} {unitChange.from} becomes {formatMeasurement(convertedExample ?? 0)} {unitChange.to}.
                  {unitChange.field === 'weightUnit'
                    ? ' Logged weights, plates, bar weights, and weight increments will all convert.'
                    : ' All logged distances will convert.'}
                </p>
                <p className="text-xs text-zinc-400">Choose “Change label only” if the saved values are already in {unitChange.to}.</p>
              </>
            )}
            {confirmation?.type === 'restore' && (
              <>
                <p className="break-words font-medium">{confirmation.filename}</p>
                <p>
                  Saved {new Date(confirmation.backup.createdAt).toLocaleDateString()} with{' '}
                  {confirmation.backup.data.workoutSets.length.toLocaleString()} sets and{' '}
                  {confirmation.backup.data.exercises.length.toLocaleString()} exercises.
                </p>
                <p>Restoring replaces the workout data, exercise library, and preferences on this device.</p>
              </>
            )}
            {confirmation?.type === 'starter' && (
              <p>Add the bundled workouts to this device. Sets that already occupy the same slot will be skipped.</p>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmation(null)}
              disabled={isApplying}
              className="rounded-lg border border-edge bg-card px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
            >
              Cancel
            </button>
            {unitChange && (
              <button
                type="button"
                onClick={() => void confirmChange('relabel')}
                disabled={isApplying}
                className="rounded-lg border border-edge bg-card px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
              >
                Change label only
              </button>
            )}
            <button
              type="button"
              onClick={() => void confirmChange()}
              disabled={isApplying}
              className={`rounded-lg px-3 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50 ${confirmation?.type === 'restore'
                ? 'bg-red-400 hover:bg-red-300'
                : 'bg-brand-500 hover:bg-brand-400'}`}
            >
              {isApplying ? 'Working…' : unitChange ? 'Convert values' : confirmation?.type === 'restore' ? 'Replace local data' : 'Add starter history'}
            </button>
          </div>
        </div>
      </dialog>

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
