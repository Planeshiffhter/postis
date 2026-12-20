'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface Batch7FeatureTabConfig {
  id: 'R12-F31' | 'R12-F32' | 'R12-F33' | 'R12-F34' | 'R12-F35';
  title: string;
  endpoint: string;
  sampleCreatePayload: () => Record<string, unknown>;
}

const BATCH7_TABS: Batch7FeatureTabConfig[] = [
  {
    id: 'R12-F31',
    title: 'Air-Gapped Sovereign Docker/Helm',
    endpoint: '/api/v2/postis/air-gapped-sovereign-docker-helm-bundle',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f31-${Date.now()}`,
      releaseTag: 'v2.7.0-sovereign',
      helmChartVersion: '2.7.0',
      airGappedMode: true,
      allowExternalEgress: false,
      coldBootSeconds: 58,
    }),
  },
  {
    id: 'R12-F32',
    title: 'Sandboxed Plugin & Hook Runtime',
    endpoint: '/api/v2/postis/sandboxed-plugin-marketplace-hook-runtime',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f32-${Date.now()}`,
      pluginSlug: 'utm-auto-tagger',
      pluginVersion: '1.2.0',
      capabilities: ['posts:read', 'hooks:pre_publish'],
      wasmSourceText:
        '(module (func (export "onPublish") (result i32) i32.const 1))',
      coldStartMs: 9,
    }),
  },
  {
    id: 'R12-F33',
    title: 'Full i18n, RTL & Compliance Pack',
    endpoint: '/api/v2/postis/full-i18n-rtl-regional-compliance-pack',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f33-${Date.now()}`,
      localeCode: 'ar-SA',
      regionalCompliancePack: 'GLOBAL',
      icuMessages: {
        'nav.schedule': 'جدولة المنشورات',
        'nav.inbox': 'البريد الوارد',
      },
      gzippedBytes: 6420,
    }),
  },
  {
    id: 'R12-F34',
    title: 'Offline-First PWA & Push Alerts',
    endpoint: '/api/v2/postis/offline-first-responsive-pwa-push-alerts',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f34-${Date.now()}`,
      deviceId: 'pwa-ios-safari-01',
      storageEngine: 'opfs',
      syncCursor: 42,
      queuedMutationsCount: 3,
      lighthousePwaScore: 98,
      pushSubscriptionEndpoint: 'https://push.postis.io/sub/device-01',
    }),
  },
  {
    id: 'R12-F35',
    title: 'Autonomous Domain Agent v2',
    endpoint: '/api/v2/postis/self-optimizing-autonomous-domain-agent-v2',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f35-${Date.now()}`,
      goalSummary: 'Optimize Q1 LinkedIn publishing cadence',
      maxSteps: 8,
      planSteps: ['collect_metrics', 'cluster_topics', 'propose_schedule'],
      planEdges: [
        { fromStep: 'collect_metrics', toStep: 'cluster_topics' },
        { fromStep: 'cluster_topics', toStep: 'propose_schedule' },
      ],
      sandboxSpinUpMs: 620,
    }),
  },
];

export interface Batch7RecordSummary {
  id: string;
  status: string;
  version: number;
  degradedFallback: boolean;
  latencyMs: number;
}

export interface PostisBatch7WorkspaceProps {
  authToken?: string;
  initialState?: ProdPanelState;
  initialTab?: Batch7FeatureTabConfig['id'];
  initialRecords?: Batch7RecordSummary[];
  initialError?: string;
}

export function PostisBatch7Workspace({
  authToken,
  initialState = 'loading',
  initialTab = 'R12-F31',
  initialRecords = [],
  initialError,
}: PostisBatch7WorkspaceProps) {
  const [activeTab, setActiveTab] =
    useState<Batch7FeatureTabConfig['id']>(initialTab);
  const [panelState, setPanelState] = useState<ProdPanelState>(initialState);
  const [records, setRecords] = useState<Batch7RecordSummary[]>(initialRecords);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(initialError);

  const tabConfig =
    BATCH7_TABS.find((t) => t.id === activeTab) ?? BATCH7_TABS[0];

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
        | { data?: Batch7RecordSummary[] }
        | Batch7RecordSummary[];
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
      data-testid="postis-batch7-workspace"
      data-state={panelState}
      className="rounded-lg border p-4 space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            Postis Production Batch 7 (R12-F31 – R12-F35)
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

      <nav className="flex flex-wrap gap-2" aria-label="Batch 7 features">
        {BATCH7_TABS.map((tab) => (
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
        <p data-testid="batch7-loading">Loading {tabConfig.id} records...</p>
      )}
      {panelState === 'empty' && (
        <p data-testid="batch7-empty">No {tabConfig.id} records yet.</p>
      )}
      {panelState === 'error' && (
        <p data-testid="batch7-error" role="alert">
          Error: {errorMsg ?? 'Unable to load records'}
        </p>
      )}
      {panelState === 'degraded' && (
        <p data-testid="batch7-degraded" role="status">
          Degraded fallback active for {tabConfig.id}.
        </p>
      )}

      {records.length > 0 && (
        <ul data-testid="batch7-list" className="divide-y">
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
