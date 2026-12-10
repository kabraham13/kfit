import React, { useCallback, useEffect, useRef, useState } from 'react';
import { parseLocalDate } from '../utils/date';

export interface ProgressPoint {
  date: string; // YYYY-MM-DD
  primary: number;
  secondary?: number;
}

interface ExerciseProgressChartProps {
  points: ProgressPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  unit: string;
}

const SERIES_PRIMARY = '#f59e0b';
const SERIES_SECONDARY = '#22c55e';
const SURFACE = '#131316';

const PAD_LEFT = 44;
const PAD_RIGHT = 16;
const PAD_TOP = 16;
const PAD_BOTTOM = 28;
const HEIGHT = 210;

function formatShortDate(iso: string, withYear = false) {
  return parseLocalDate(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(withYear ? { year: 'numeric' } : {}),
  });
}

export const ExerciseProgressChart: React.FC<ExerciseProgressChartProps> = ({
  points,
  primaryLabel,
  secondaryLabel,
  unit,
}) => {
  const [width, setWidth] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  const containerRef = useCallback((el: HTMLDivElement | null) => {
    observerRef.current?.disconnect();
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      setWidth(entries[0].contentRect.width);
    });
    observer.observe(el);
    observerRef.current = observer;
    setWidth(el.clientWidth);
  }, []);

  useEffect(() => () => observerRef.current?.disconnect(), []);

  const pointsKey = points.map((p) => p.date).join(',');
  useEffect(() => {
    setHoverIndex(null);
  }, [pointsKey]);

  const w = width > 0 ? width : 320;
  const plotW = Math.max(0, w - PAD_LEFT - PAD_RIGHT);
  const plotH = HEIGHT - PAD_TOP - PAD_BOTTOM;

  if (points.length < 2) {
    return (
      <div className="text-center py-7 text-xs text-zinc-500">
        Log at least two sessions to see your progress chart.
      </div>
    );
  }

  const hasSecondary = Boolean(secondaryLabel) && points.some((p) => p.secondary !== undefined);

  const times = points.map((p) => parseLocalDate(p.date).getTime());
  const minTime = times[0];
  const maxTime = times[times.length - 1];
  const timeSpan = Math.max(1, maxTime - minTime);

  const values = points.flatMap((p) =>
    hasSecondary && p.secondary !== undefined ? [p.primary, p.secondary] : [p.primary]
  );
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const span = rawMax - rawMin || rawMax || 1;
  const yMin = Math.max(0, rawMin - span * 0.15);
  const yMax = rawMax + span * 0.15;

  const xFor = (i: number) => PAD_LEFT + ((times[i] - minTime) / timeSpan) * plotW;
  const yFor = (v: number) => PAD_TOP + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const lineForPrimary = () =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.primary).toFixed(1)}`).join(' ');

  const lineForSecondary = () =>
    points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.secondary ?? p.primary).toFixed(1)}`)
      .join(' ');

  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * (yMax - yMin));

  const spansYears =
    parseLocalDate(points[0].date).getFullYear() !==
    parseLocalDate(points[points.length - 1].date).getFullYear();
  const showMarkers = points.length <= 30;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    let nearest = 0;
    let best = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(xFor(i) - x);
      if (d < best) {
        best = d;
        nearest = i;
      }
    }
    setHoverIndex(nearest);
  };

  const active = hoverIndex !== null ? points[hoverIndex] : null;

  return (
    <div ref={containerRef} className="w-full">
      {/* Legend */}
      <div className="flex items-center gap-4 mb-1 px-1">
        <div className="flex items-center gap-1.5">
          <span className="w-3 h-0.5 rounded-full" style={{ backgroundColor: SERIES_PRIMARY }} />
          <span className="text-[11px] font-medium text-zinc-400">{primaryLabel}</span>
        </div>
        {hasSecondary && secondaryLabel && (
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 rounded-full" style={{ backgroundColor: SERIES_SECONDARY }} />
            <span className="text-[11px] font-medium text-zinc-400">{secondaryLabel}</span>
          </div>
        )}
        <div className="ml-auto text-[11px] font-mono text-zinc-500">
          {points.length} sessions
        </div>
      </div>

      <svg
        width={w}
        height={HEIGHT}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIndex(null)}
        style={{ touchAction: 'pan-y' }}
        role="img"
        aria-label={`Progress chart over ${points.length} sessions`}
      >
        {gridValues.map((v, i) => (
          <g key={i}>
            <line
              x1={PAD_LEFT}
              y1={yFor(v)}
              x2={w - PAD_RIGHT}
              y2={yFor(v)}
              stroke="#232329"
              strokeWidth={1}
            />
            <text
              x={PAD_LEFT - 8}
              y={yFor(v) + 3}
              textAnchor="end"
              className="fill-zinc-500"
              style={{ fontSize: 10, fontWeight: 600 }}
            >
              {Math.round(v)}
            </text>
          </g>
        ))}

        <text
          x={PAD_LEFT}
          y={HEIGHT - 8}
          className="fill-zinc-500"
          style={{ fontSize: 10, fontWeight: 600 }}
        >
          {formatShortDate(points[0].date, spansYears)}
        </text>
        <text
          x={w - PAD_RIGHT}
          y={HEIGHT - 8}
          textAnchor="end"
          className="fill-zinc-500"
          style={{ fontSize: 10, fontWeight: 600 }}
        >
          {formatShortDate(points[points.length - 1].date, spansYears)}
        </text>

        {hoverIndex !== null && (
          <line
            x1={xFor(hoverIndex)}
            y1={PAD_TOP}
            x2={xFor(hoverIndex)}
            y2={PAD_TOP + plotH}
            stroke="#3f3f46"
            strokeWidth={1}
          />
        )}

        {hasSecondary && (
          <path
            d={lineForSecondary()}
            fill="none"
            stroke={SERIES_SECONDARY}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        <path
          d={lineForPrimary()}
          fill="none"
          stroke={SERIES_PRIMARY}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {showMarkers &&
          points.map((p, i) => (
            <g key={i}>
              {hasSecondary && p.secondary !== undefined && (
                <circle
                  cx={xFor(i)}
                  cy={yFor(p.secondary)}
                  r={3.5}
                  fill={SERIES_SECONDARY}
                  stroke={SURFACE}
                  strokeWidth={2}
                />
              )}
              <circle
                cx={xFor(i)}
                cy={yFor(p.primary)}
                r={3.5}
                fill={SERIES_PRIMARY}
                stroke={SURFACE}
                strokeWidth={2}
              />
            </g>
          ))}

        {hoverIndex !== null && !showMarkers && (
          <g>
            {hasSecondary && points[hoverIndex].secondary !== undefined && (
              <circle
                cx={xFor(hoverIndex)}
                cy={yFor(points[hoverIndex].secondary!)}
                r={4}
                fill={SERIES_SECONDARY}
                stroke={SURFACE}
                strokeWidth={2}
              />
            )}
            <circle
              cx={xFor(hoverIndex)}
              cy={yFor(points[hoverIndex].primary)}
              r={4}
              fill={SERIES_PRIMARY}
              stroke={SURFACE}
              strokeWidth={2}
            />
          </g>
        )}
      </svg>

      {/* Readout */}
      <div className="flex items-center justify-center gap-3 mt-1 h-5 text-[11px] font-medium">
        {active ? (
          <>
            <span className="text-zinc-400">{formatShortDate(active.date)}</span>
            <span className="text-zinc-100 font-mono">
              {active.primary} {unit}
            </span>
            {hasSecondary && active.secondary !== undefined && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-emerald-400 font-mono">
                  {secondaryLabel} {active.secondary} {unit}
                </span>
              </>
            )}
          </>
        ) : (
          <span className="text-zinc-600">Tap or hover chart for session details</span>
        )}
      </div>
    </div>
  );
};
