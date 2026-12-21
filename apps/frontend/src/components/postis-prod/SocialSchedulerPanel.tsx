import React from 'react';

export type ProdPanelState =
  | 'loading'
  | 'empty'
  | 'error'
  | 'degraded'
  | 'active';

export interface SocialScheduleViewItem {
  id: string;
  campaignName: string;
  networks: string[];
  status: string;
  version: number;
  scheduledAtIso: string;
}

export interface SocialSchedulerPanelProps {
  state: ProdPanelState;
  items: SocialScheduleViewItem[];
  errorMessage?: string;
  onRetry?: () => void;
  onCreateClick?: () => void;
}

export const SocialSchedulerPanel: React.FC<SocialSchedulerPanelProps> = ({
  state,
  items,
  errorMessage,
  onRetry,
  onCreateClick,
}) => {
  return (
    <section
      role="region"
      aria-label="Multi-Channel Social Scheduler"
      data-feature-id="R12-F01"
      data-panel-state={state}
      className="rounded-lg border border-neutral-200 p-4"
    >
      <header className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold">
          Multi-Channel Social Scheduler (20+ Nets)
        </h2>
        {onCreateClick && (
          <button
            type="button"
            onClick={onCreateClick}
            className="rounded bg-black px-3 py-1.5 text-sm font-medium text-white"
          >
            New Schedule
          </button>
        )}
      </header>

      {state === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="text-sm text-neutral-600"
        >
          Loading scheduled multi-channel campaigns...
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          <p>{errorMessage || 'Failed to load scheduled campaigns.'}</p>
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
          Degraded local queue active for this workspace. Posts will replay
          automatically once upstream social pools recover.
        </div>
      )}

      {state === 'empty' && (
        <p className="text-sm text-neutral-600">
          No social schedules created yet.
        </p>
      )}

      {(state === 'active' || state === 'degraded') && items.length > 0 && (
        <ul className="space-y-2" aria-label="Scheduled campaigns">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between rounded border p-2 text-sm"
            >
              <div>
                <p className="font-medium">{item.campaignName}</p>
                <p className="text-xs text-neutral-500">
                  {item.networks.join(', ')} · v{item.version} ·{' '}
                  {item.scheduledAtIso}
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
