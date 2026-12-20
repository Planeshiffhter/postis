'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface Batch2ItemSummary {
  id: string;
  title: string;
  meta: string;
  status: string;
  version: number;
}

export interface PostisBatch2WorkspaceProps {
  apiBaseUrl?: string;
  initialState?: ProdPanelState;
}

interface GenericApiRecord {
  id: string;
  status: string;
  version: number;
  degradedFallback?: boolean;
  payload: Record<string, unknown>;
}

const FEATURE_META = [
  {
    id: 'R12-F06',
    title: 'Brand-Voice Memory & Approval Queues',
    endpoint: 'brand-voice-approvals',
  },
  {
    id: 'R12-F07',
    title: 'Attribution UTM Sync with R29',
    endpoint: 'attribution-utm',
  },
  {
    id: 'R12-F08',
    title: 'Competitor Trend & Cadence Radar',
    endpoint: 'competitor-radar',
  },
  {
    id: 'R12-F09',
    title: 'R22 Authzed ReBAC & Tenant Isolation',
    endpoint: 'rebac',
  },
  {
    id: 'R12-F10',
    title: 'R38 Unified AI Router & DLP Guardrails',
    endpoint: 'ai-router',
  },
] as const;

export const PostisBatch2Workspace: React.FC<PostisBatch2WorkspaceProps> = ({
  apiBaseUrl = '/api/v2/postis',
  initialState = 'loading',
}) => {
  const [state, setState] = useState<ProdPanelState>(initialState);
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const [itemsByFeature, setItemsByFeature] = useState<
    Record<string, Batch2ItemSummary[]>
  >({});
  const [promptInput, setPromptInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setState('loading');
    setErrorMessage(undefined);
    try {
      const opts: RequestInit = {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      };
      const responses = await Promise.all(
        FEATURE_META.map((f) => fetch(`${apiBaseUrl}/${f.endpoint}`, opts))
      );
      if (responses.some((r) => !r.ok)) {
        throw new Error(
          'Failed to load one or more Batch 2 governance modules'
        );
      }
      const payloads = (await Promise.all(
        responses.map((r) => r.json())
      )) as Array<{ data?: GenericApiRecord[] }>;

      const mapped: Record<string, Batch2ItemSummary[]> = {};
      let total = 0;
      let anyDegraded = false;

      FEATURE_META.forEach((f, idx) => {
        const rows = payloads[idx]?.data ?? [];
        if (rows.some((r) => Boolean(r.degradedFallback))) {
          anyDegraded = true;
        }
        total += rows.length;
        mapped[f.id] = rows.map((r) => ({
          id: r.id,
          title: String(
            r.payload.brandName ??
              r.payload.utmCampaign ??
              r.payload.radarName ??
              r.payload.objectId ??
              r.payload.selectedModel ??
              r.id
          ),
          meta: `v${r.version}`,
          status: r.status,
          version: r.version,
        }));
      });

      setItemsByFeature(mapped);
      setState(anyDegraded ? 'degraded' : total > 0 ? 'active' : 'empty');
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unexpected Batch 2 workspace error'
      );
      setState('error');
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof fetch !== 'function') {
      return;
    }
    const timer = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  const handleRouteAiPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim()) {
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${apiBaseUrl}/ai-router`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: `ui-ai-${Date.now()}`,
          prompt: promptInput.trim(),
          preference: 'balanced',
        }),
      });
      if (!res.ok) {
        throw new Error(`AI routing failed (${res.status})`);
      }
      setPromptInput('');
      await loadAll();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to route AI prompt'
      );
      setState('error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRecord = async (endpoint: string, id: string) => {
    await fetch(`${apiBaseUrl}/${endpoint}/${id}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    await loadAll();
  };

  return (
    <section
      role="region"
      aria-label="Postis Production Batch 2 Governance and Intelligence"
      data-testid="postis-batch2-workspace"
      data-panel-state={state}
      className="mx-auto max-w-6xl space-y-6 p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold">
            Governance, Attribution, ReBAC &amp; AI DLP Suite
          </h2>
          <p className="text-sm text-neutral-600">
            Batch 2 (R12-F06 through R12-F10) — Live Prisma persistence &amp;
            fail-closed controls
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="rounded border px-3 py-1.5 text-sm font-medium"
        >
          Refresh Batch 2
        </button>
      </header>

      <form
        onSubmit={(e) => void handleRouteAiPrompt(e)}
        aria-label="Run DLP-Protected AI Route"
        className="flex flex-wrap gap-3 rounded-lg border border-neutral-200 p-4"
      >
        <input
          type="text"
          aria-label="AI prompt"
          placeholder="Enter prompt (PII/keys automatically redacted by DLP)"
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          className="min-w-[260px] flex-1 rounded border px-3 py-2 text-sm"
          required
        />
        <button
          type="submit"
          disabled={submitting}
          className="rounded bg-black px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {submitting ? 'Routing...' : 'Route via R38 DLP'}
        </button>
      </form>

      {state === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          className="text-sm text-neutral-600"
        >
          Loading Batch 2 governance &amp; intelligence records...
        </div>
      )}

      {state === 'error' && (
        <div
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          <p>{errorMessage || 'Failed to load Batch 2 modules.'}</p>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="mt-2 underline"
          >
            Retry
          </button>
        </div>
      )}

      {state === 'degraded' && (
        <div
          role="status"
          aria-live="polite"
          className="rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900"
        >
          Deterministic local fallback active for one or more Batch 2 modules.
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {FEATURE_META.map((feature) => {
          const rows = itemsByFeature[feature.id] ?? [];
          return (
            <section
              key={feature.id}
              role="region"
              aria-label={feature.title}
              data-feature-id={feature.id}
              data-panel-state={state}
              className="rounded-lg border border-neutral-200 p-4"
            >
              <h3 className="mb-2 text-base font-semibold">{feature.title}</h3>
              {rows.length === 0 ? (
                <p className="text-sm text-neutral-600">No records yet.</p>
              ) : (
                <ul className="space-y-2">
                  {rows.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between rounded border p-2 text-sm"
                    >
                      <div>
                        <p className="font-medium">{item.title}</p>
                        <p className="text-xs text-neutral-500">
                          {item.meta} · {item.status}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleDeleteRecord(feature.endpoint, item.id)
                        }
                        className="text-xs text-red-700 underline"
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
};
