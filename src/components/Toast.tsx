import React from 'react';
import { Trophy, RotateCcw, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  kind: 'pr' | 'undo' | 'info';
  message: string;
  onUndo?: () => void;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  if (!toast) return null;

  const isPR = toast.kind === 'pr';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 right-4 z-50 max-w-md mx-auto animate-fade-in"
    >
      <div
        className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border bg-surface/95 backdrop-blur-md ${
          isPR ? 'border-emerald-500/50' : 'border-edge'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {isPR && (
            <div className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0">
              <Trophy className="w-4 h-4" />
            </div>
          )}
          <span className="text-xs font-medium text-zinc-100 truncate">
            {toast.message}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                toast.onUndo?.();
                onDismiss();
              }}
              className="px-2.5 py-1 rounded-md bg-brand-500 hover:bg-brand-400 text-zinc-950 text-xs font-semibold flex items-center gap-1 transition"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Undo</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="p-1 text-zinc-500 hover:text-zinc-200 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
