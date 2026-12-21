import React from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface ViralHookThreadViewItem {
  id: string;
  topic: string;
  platform: string;
  averageHookScore: number;
  status: string;
  version: number;
}

export interface ViralHookStudioPanelProps {
  state: ProdPanelState;
  items: ViralHookThreadViewItem[];
  errorMessage?: string;
  onRetry?: () => void;
}

export const ViralHookStudioPanel: React.FC<ViralHookStudioPanelProps> = ({
  state,
  items,
  errorMessage,
  onRetry,
}) => {
  return (
    <section
      role="region"
      aria-label="AI Viral Hook and Thread Studio"
      data-feature-id="R12-F02"
      data-panel-state={state}
      className="rounded-lg border border-neutral-200 p-4"
    >
      <h2 className="mb-3 text-base font-semibold">
        AI Viral Hook &amp; Thread Studio
      </h2>

      {state === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="text-sm text-neutral-600"
        >
          Loading viral hook threads...
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          <p>{errorMessage || 'Failed to load viral hook threads.'}</p>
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
          Using local heuristic hook scoring while upstream R38 AI routing
          recovers.
        </div>
      )}

      {state === 'empty' && (
        <p className="text-sm text-neutral-600">No hook threads drafted yet.</p>
      )}

      {(state === 'active' || state === 'degraded') && items.length > 0 && (
        <ul className="space-y-2" aria-label="Viral hook threads">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between rounded border p-2 text-sm"
            >
              <div>
                <p className="font-medium">{item.topic}</p>
                <p className="text-xs text-neutral-500">
                  {item.platform} · Hook score {item.averageHookScore}/100 · v
                  {item.version}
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
