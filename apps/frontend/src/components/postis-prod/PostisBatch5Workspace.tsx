'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface Batch5FeatureTabConfig {
  id: 'R12-F21' | 'R12-F22' | 'R12-F23' | 'R12-F24' | 'R12-F25';
  title: string;
  endpoint: string;
  sampleCreatePayload: () => Record<string, unknown>;
}

const BATCH5_TABS: Batch5FeatureTabConfig[] = [
  {
    id: 'R12-F21',
    title: 'Edge Caching & Streaming Latency',
    endpoint: '/api/v2/postis/edge-caching-streaming-latency-optimization',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f21-${Date.now()}`,
      routeKey: 'GET /api/v2/posts/feed',
      baselineP95Ms: 420,
      optimizedP95Ms: 185,
      singleflightCoalescedCount: 48,
      cacheHitRatio: 0.94,
    }),
  },
  {
    id: 'R12-F22',
    title: 'R11 CRDT Multiplayer Co-Editing',
    endpoint: '/api/v2/postis/r11-crdt-multiplayer-co-editing-presence',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f22-${Date.now()}`,
      documentId: 'doc-campaign-q4',
      stateVector: { 'client-a': 3, 'client-b': 2 },
      activeEditors: ['editor-alice', 'editor-bob'],
      encodedDeltaBase64: 'Q1JEVF9ERUxUQV9WMQ==',
    }),
  },
  {
    id: 'R12-F23',
    title: 'R37 Embedded Analytics & Executive BI',
    endpoint: '/api/v2/postis/r37-embedded-analytics-executive-dashboards',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f23-${Date.now()}`,
      dashboardId: 'exec-growth-overview',
      scheduleCron: '0 8 * * 1',
      ttlSeconds: 600,
      widgetRenderP95Ms: 88,
    }),
  },
  {
    id: 'R12-F24',
    title: 'R01 Deterministic PDF/A Branded Export',
    endpoint: '/api/v2/postis/r01-deterministic-pdf-branded-report-export',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f24-${Date.now()}`,
      templateName: 'executive-monthly-brief',
      brandTitle: 'Postis Q4 Performance Report',
      htmlTemplateBody:
        '<section><h1>Executive Summary</h1><p>Growth +42%</p></section>',
      pageCount: 6,
      renderDurationMs: 1450,
    }),
  },
  {
    id: 'R12-F25',
    title: 'R16 Feature Flags & Controlled Rollout',
    endpoint: '/api/v2/postis/r16-feature-flags-controlled-rollout-sdk',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f25-${Date.now()}`,
      flagKey: 'ai-video-composer-v2',
      subjectId: 'org-meridian-001',
      rolloutPercentage: 50,
      killSwitchEnabled: false,
    }),
  },
];

export interface Batch5RecordSummary {
  id: string;
  status: string;
  version: number;
  degradedFallback: boolean;
  latencyMs: number;
}

export interface PostisBatch5WorkspaceProps {
  authToken?: string;
  initialState?: ProdPanelState;
  initialTab?: Batch5FeatureTabConfig['id'];
  initialRecords?: Batch5RecordSummary[];
  initialError?: string;
}

export function PostisBatch5Workspace({
  authToken,
  initialState = 'loading',
  initialTab = 'R12-F21',
  initialRecords = [],
  initialError,
}: PostisBatch5WorkspaceProps) {
  const [activeTab, setActiveTab] =
    useState<Batch5FeatureTabConfig['id']>(initialTab);
  const [panelState, setPanelState] = useState<ProdPanelState>(initialState);
  const [records, setRecords] = useState<Batch5RecordSummary[]>(initialRecords);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(initialError);

  const tabConfig =
    BATCH5_TABS.find((t) => t.id === activeTab) ?? BATCH5_TABS[0];

  const loadRecords = useCallback(async () => {
    setPanelState('loading');
    setErrorMsg(undefined);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch(tabConfig.endpoint, {
        credentials: 'include',
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const rawJson = (await res.json()) as
        | { data?: Batch5RecordSummary[] }
        | Batch5RecordSummary[];
      const data = Array.isArray(rawJson)
        ? rawJson
        : Array.isArray(rawJson?.data)
        ? rawJson.data
        : [];
      setRecords(data);
      if (data.length === 0) {
        setPanelState('empty');
      } else if (data.some((r) => r.degradedFallback)) {
        setPanelState('degraded');
      } else {
        setPanelState('active');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed');
      setPanelState('error');
    }
  }, [authToken, tabConfig.endpoint]);

  useEffect(() => {
    // cookie or bearer session supported
    const timer = window.setTimeout(() => {
      void loadRecords();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authToken, loadRecords]);

  const handleCreate = async () => {
    setErrorMsg(undefined);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch(tabConfig.endpoint, {
        credentials: 'include',
        method: 'POST',
        headers,
        body: JSON.stringify(tabConfig.sampleCreatePayload()),
      });
      if (!res.ok) {
        throw new Error(`Create failed: HTTP ${res.status}`);
      }
      await loadRecords();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Create failed');
      setPanelState('error');
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(undefined);
    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetch(`${tabConfig.endpoint}/${id}`, {
        credentials: 'include',
        method: 'DELETE',
        headers,
      });
      if (!res.ok) {
        throw new Error(`Delete failed: HTTP ${res.status}`);
      }
      await loadRecords();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Delete failed');
      setPanelState('error');
    }
  };

  return (
    <section
      data-testid="postis-batch5-workspace"
      data-state={panelState}
      className="rounded-lg border p-4 space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            Postis Production Batch 5 (R12-F21 – R12-F25)
          </h2>
          <p className="text-xs text-gray-500">
            Active: {tabConfig.id} — {tabConfig.title}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleCreate()}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white"
        >
          Create {tabConfig.id} Record
        </button>
      </header>

      <nav className="flex flex-wrap gap-2" aria-label="Batch 5 features">
        {BATCH5_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded px-2.5 py-1 text-xs border ${
              tab.id === activeTab
                ? 'bg-gray-900 text-white'
                : 'bg-white text-gray-700'
            }`}
          >
            {tab.id}: {tab.title}
          </button>
        ))}
      </nav>

      {panelState === 'loading' && (
        <p data-testid="batch5-loading">Loading {tabConfig.id} records...</p>
      )}
      {panelState === 'empty' && (
        <p data-testid="batch5-empty">No {tabConfig.id} records yet.</p>
      )}
      {panelState === 'error' && (
        <p data-testid="batch5-error" role="alert">
          Error: {errorMsg ?? 'Unable to load records'}
        </p>
      )}
      {panelState === 'degraded' && (
        <p data-testid="batch5-degraded" role="status">
          Degraded fallback active for {tabConfig.id}.
        </p>
      )}

      {records.length > 0 && (
        <ul data-testid="batch5-list" className="divide-y">
          {records.map((rec) => (
            <li
              key={rec.id}
              className="flex items-center justify-between py-2 text-sm"
            >
              <span>
                {rec.id} — {rec.status} (v{rec.version}, {rec.latencyMs}ms)
              </span>
              <button
                type="button"
                onClick={() => void handleDelete(rec.id)}
                className="text-xs text-red-600 underline"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
