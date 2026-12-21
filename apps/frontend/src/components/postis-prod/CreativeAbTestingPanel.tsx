import React from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface CreativeAbExperimentViewItem {
  id: string;
  experimentName: string;
  leadingVariantId: string;
  liftPercent: number;
  confidencePercent: number;
  status: string;
  version: number;
}

export interface CreativeAbTestingPanelProps {
  state: ProdPanelState;
  items: CreativeAbExperimentViewItem[];
  errorMessage?: string;
  onRetry?: () => void;
}

export const CreativeAbTestingPanel: React.FC<CreativeAbTestingPanelProps> = ({
  state,
  items,
  errorMessage,
  onRetry,
}) => {
  return (
    <section
      role="region"
      aria-label="Creative Variant A/B Testing"
      data-feature-id="R12-F04"
      data-panel-state={state}
      className="rounded-lg border border-neutral-200 p-4"
    >
      <h2 className="mb-3 text-base font-semibold">
        R16 Creative Variant A/B Testing
      </h2>

      {state === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="text-sm text-neutral-600"
        >
          Loading creative A/B experiments...
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          <p>{errorMessage || 'Failed to load A/B experiments.'}</p>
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
          Deterministic local HMAC traffic split active while R16 analytics sync
          recovers.
        </div>
      )}

      {state === 'empty' && (
        <p className="text-sm text-neutral-600">No A/B experiments running.</p>
      )}

      {(state === 'active' || state === 'degraded') && items.length > 0 && (
        <ul className="space-y-2" aria-label="Creative A/B experiments">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between rounded border p-2 text-sm"
            >
              <div>
                <p className="font-medium">{item.experimentName}</p>
                <p className="text-xs text-neutral-500">
                  Leader: {item.leadingVariantId} · Lift {item.liftPercent}% (
                  {item.confidencePercent}% conf) · v{item.version}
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
