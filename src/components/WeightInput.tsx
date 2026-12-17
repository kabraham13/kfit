import { Minus, Plus } from 'lucide-react';
import { formatMeasurement } from '../utils/units';

interface WeightInputProps {
  label: string;
  unit: string;
  value: number;
  increment: number;
  onChange: (weight: number) => void;
  onAdjust: (amount: number) => void;
}

export function WeightInput({ label, unit, value, increment, onChange, onAdjust }: WeightInputProps) {
  const incrementLabel = `${formatMeasurement(increment)} ${unit}`;
  return (
    <div className="space-y-1">
      <input
        type="number"
        inputMode="decimal"
        step="any"
        aria-label={`${label} in ${unit}`}
        value={value ? formatMeasurement(value) : ''}
        placeholder="0"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onChange(parseFloat(event.currentTarget.value) || 0)}
        className="w-full bg-well border border-edge focus:border-brand-500 text-zinc-100 placeholder:text-zinc-600 font-bold text-center py-2 rounded-xl text-base outline-none transition"
      />
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={() => onAdjust(-increment)}
          disabled={value <= 0}
          aria-label={`Decrease ${label.toLowerCase()} by ${incrementLabel}`}
          title={`−${incrementLabel}`}
          className="grid h-8 place-items-center rounded-md border border-edge bg-well text-zinc-300 hover:border-brand-500/50 hover:text-brand-400 disabled:opacity-35 transition"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onAdjust(increment)}
          aria-label={`Increase ${label.toLowerCase()} by ${incrementLabel}`}
          title={`+${incrementLabel}`}
          className="grid h-8 place-items-center rounded-md border border-edge bg-well text-zinc-300 hover:border-brand-500/50 hover:text-brand-400 transition"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
