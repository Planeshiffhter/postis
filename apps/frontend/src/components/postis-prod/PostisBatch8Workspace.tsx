'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface Batch8FeatureTabConfig {
  id: 'R12-F36' | 'R12-F37' | 'R12-F38' | 'R12-F39' | 'R12-F40';
  title: string;
  endpoint: string;
  sampleCreatePayload: () => Record<string, unknown>;
}

const BATCH8_TABS: Batch8FeatureTabConfig[] = [
  {
    id: 'R12-F36',
    title: 'Active-Active Multi-Region Geo-Replication',
    endpoint: '/api/v2/postis/active-active-multi-region-geo-replication',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f36-${Date.now()}`,
      homeRegion: 'ap-south-1',
      replicaRegions: ['eu-central-1', 'us-east-1'],
      edgeToRegionTtfbMs: 52,
    }),
  },
  {
    id: 'R12-F37',
    title: 'Cross-Org Federated Sharing & Marketplace',
    endpoint: '/api/v2/postis/cross-org-federated-sharing-data-marketplace',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f37-${Date.now()}`,
      peerTenantId: 'org-partner-meridian',
      requestedCapabilities: ['datasets:read', 'campaigns:sync'],
      peerCapabilities: ['datasets:read', 'campaigns:sync', 'billing:read'],
    }),
  },
  {
    id: 'R12-F38',
    title: 'Standalone Web Application',
    endpoint: '/api/v2/postis/standalone-web-application',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f38-${Date.now()}`,
      activeRoute: '/calendar',
      commandPaletteEnabled: true,
      wcagCriticalViolations: 0,
      lcpMs: 820,
      clsScore: 0.02,
      inpMs: 65,
    }),
  },
  {
    id: 'R12-F39',
    title: 'Standalone Desktop Application',
    endpoint: '/api/v2/postis/standalone-desktop-application',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f39-${Date.now()}`,
      deviceId: 'tauri-macos-studio-01',
      platform: 'macos',
      lastSeq: 108,
      pendingOpsCount: 0,
      coldLaunchMs: 920,
      idleRamMb: 128,
      airGappedMode: false,
    }),
  },
  {
    id: 'R12-F40',
    title: 'Final Platform Integration (P1 Meridian)',
    endpoint:
      '/api/v2/postis/final-platform-integration-p1-meridian-revenue-os',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f40-${Date.now()}`,
      platformId: 'P1_MERIDIAN_REVENUE_OS',
      participatingRepos: ['R12', 'R18', 'R20', 'R21', 'R22', 'R26', 'R29'],
      sdkHopOverheadMs: 14,
      zedTokenPlain: 'zed_token_p1_wave1_001',
      standaloneModeGuaranteed: true,
    }),
  },
];

export interface Batch8RecordSummary {
  id: string;
  status: string;
  version: number;
  degradedFallback: boolean;
  latencyMs: number;
}

export interface PostisBatch8WorkspaceProps {
  authToken?: string;
  initialState?: ProdPanelState;
  initialTab?: Batch8FeatureTabConfig['id'];
  initialRecords?: Batch8RecordSummary[];
  initialError?: string;
}

export function PostisBatch8Workspace({
  authToken,
  initialState = 'loading',
  initialTab = 'R12-F36',
  initialRecords = [],
  initialError,
}: PostisBatch8WorkspaceProps) {
  const [activeTab, setActiveTab] =
    useState<Batch8FeatureTabConfig['id']>(initialTab);
  const [panelState, setPanelState] = useState<ProdPanelState>(initialState);
  const [records, setRecords] = useState<Batch8RecordSummary[]>(initialRecords);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(initialError);

  const tabConfig =
    BATCH8_TABS.find((t) => t.id === activeTab) ?? BATCH8_TABS[0];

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
        | { data?: Batch8RecordSummary[] }
        | Batch8RecordSummary[];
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
      data-testid="postis-batch8-workspace"
      data-state={panelState}
      className="rounded-lg border p-4 space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            Postis Production Batch 8 (R12-F36 – R12-F40)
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

      <nav className="flex flex-wrap gap-2" aria-label="Batch 8 features">
        {BATCH8_TABS.map((tab) => (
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
        <p data-testid="batch8-loading">Loading {tabConfig.id} records...</p>
      )}
      {panelState === 'empty' && (
        <p data-testid="batch8-empty">No {tabConfig.id} records yet.</p>
      )}
      {panelState === 'error' && (
        <p data-testid="batch8-error" role="alert">
          Error: {errorMsg ?? 'Unable to load records'}
        </p>
      )}
      {panelState === 'degraded' && (
        <p data-testid="batch8-degraded" role="status">
          Degraded fallback active for {tabConfig.id}.
        </p>
      )}

      {records.length > 0 && (
        <ul data-testid="batch8-list" className="divide-y">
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
