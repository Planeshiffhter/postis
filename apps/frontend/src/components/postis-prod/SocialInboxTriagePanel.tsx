import React from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface SocialInboxTriageViewItem {
  id: string;
  clusterTitle: string;
  priority: string;
  messageCount: number;
  status: string;
  version: number;
}

export interface SocialInboxTriagePanelProps {
  state: ProdPanelState;
  items: SocialInboxTriageViewItem[];
  errorMessage?: string;
  onRetry?: () => void;
}

export const SocialInboxTriagePanel: React.FC<SocialInboxTriagePanelProps> = ({
  state,
  items,
  errorMessage,
  onRetry,
}) => {
  return (
    <section
      role="region"
      aria-label="Unified Social Inbox and Comment Triage"
      data-feature-id="R12-F05"
      data-panel-state={state}
      className="rounded-lg border border-neutral-200 p-4"
    >
      <h2 className="mb-3 text-base font-semibold">
        Unified Social Inbox &amp; Comment Triage
      </h2>

      {state === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="text-sm text-neutral-600"
        >
          Loading triaged inbox clusters...
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          <p>{errorMessage || 'Failed to load inbox triage queue.'}</p>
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
          Local deterministic urgency triage active while upstream webhook
          stream recovers.
        </div>
      )}

      {state === 'empty' && (
        <p className="text-sm text-neutral-600">Inbox triage queue is clear.</p>
      )}

      {(state === 'active' || state === 'degraded') && items.length > 0 && (
        <ul className="space-y-2" aria-label="Inbox triage clusters">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between rounded border p-2 text-sm"
            >
              <div>
                <p className="font-medium">{item.clusterTitle}</p>
                <p className="text-xs text-neutral-500">
                  {item.priority} · {item.messageCount} messages · v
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
