import React from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface ShortFormVideoViewItem {
  id: string;
  title: string;
  aspectRatio: string;
  durationSec: number;
  status: string;
  version: number;
}

export interface ShortFormVideoPanelProps {
  state: ProdPanelState;
  items: ShortFormVideoViewItem[];
  errorMessage?: string;
  onRetry?: () => void;
}

export const ShortFormVideoPanel: React.FC<ShortFormVideoPanelProps> = ({
  state,
  items,
  errorMessage,
  onRetry,
}) => {
  return (
    <section
      role="region"
      aria-label="Automated Short-Form Video Generation"
      data-feature-id="R12-F03"
      data-panel-state={state}
      className="rounded-lg border border-neutral-200 p-4"
    >
      <h2 className="mb-3 text-base font-semibold">
        R09/R17 Automated Short-Form Video Gen
      </h2>

      {state === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="text-sm text-neutral-600"
        >
          Loading video render pipeline jobs...
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          <p>{errorMessage || 'Failed to load video render jobs.'}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} className="mt-2 underline">
              Retry
            </button>
          )}
        </div>
      )}

      {state === 'degraded' && (
        <div
          role="status"
          aria-live="polite"
          className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900"
        >
          Using local FFmpeg fallback profile while GPU render pool recovers.
        </div>
      )}

      {state === 'empty' && (
        <p className="text-sm text-neutral-600">
          No short-form video jobs queued.
        </p>
      )}

      {(state === 'active' || state === 'degraded') && items.length > 0 && (
        <ul className="space-y-2" aria-label="Short-form video jobs">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between rounded border p-2 text-sm"
            >
              <div>
                <p className="font-medium">{item.title}</p>
                <p className="text-xs text-neutral-500">
                  {item.aspectRatio} · {item.durationSec}s · v{item.version}
                </p>
              </div>
              <span className="rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium">
                {item.status}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
