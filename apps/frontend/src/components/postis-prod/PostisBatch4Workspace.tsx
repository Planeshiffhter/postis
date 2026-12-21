'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ProdPanelState } from './panel-state';

export interface Batch4FeatureTabConfig {
  id: 'R12-F16' | 'R12-F17' | 'R12-F18' | 'R12-F19' | 'R12-F20';
  title: string;
  endpoint: string;
  sampleCreatePayload: () => Record<string, unknown>;
}

const BATCH4_TABS: Batch4FeatureTabConfig[] = [
  {
    id: 'R12-F16',
    title: 'Frozen v1.0 OpenAPI/gRPC SDK Grants',
    endpoint: '/api/v2/postis/frozen-v1-0-openapi-grpc-typed-client-sdks',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f16-${Date.now()}`,
      grantName: 'production-ts-sdk',
      sdkTarget: 'typescript',
      scopes: ['posts:read', 'posts:write'],
      openApiContractText: '{"openapi":"3.1.0","info":{"version":"1.0.0"}}',
    }),
  },
  {
    id: 'R12-F17',
    title: 'Postgres/Object-Store Partitioning',
    endpoint: '/api/v2/postis/postgres-object-store-partitioning-backup',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f17-${Date.now()}`,
      tableName: 'postis_posts_archive',
      timeRangeBucket: '2026-12',
      partitionCount: 16,
      retentionDays: 365,
      complianceTier: 'SOC2',
      objectStoreUri: 's3://postis-backups/2026-12/p0.parquet',
      estimatedRowCount: 5000000,
    }),
  },
  {
    id: 'R12-F18',
    title: 'R08 Zero-Knowledge E2EE Vault',
    endpoint: '/api/v2/postis/r08-zero-knowledge-e2ee-sensitive-vault-mode',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f18-${Date.now()}`,
      vaultLabel: 'oauth-refresh-secrets',
      keyId: 'kms-key-v1',
      sensitivePlaintext: 'encrypted-payload-sample',
      allowedReaders: ['actor-admin'],
    }),
  },
  {
    id: 'R12-F19',
    title: 'Zero-Friction Importer & Templates',
    endpoint: '/api/v2/postis/zero-friction-importer-interactive-templates',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f19-${Date.now()}`,
      sourcePlatform: 'notion',
      templateId: 'saas-launch-30d',
      rawTitles: ['Launch Day Announcement', 'Customer Story Thread'],
      estimatedLcpMs: 740,
    }),
  },
  {
    id: 'R12-F20',
    title: 'Stripe Usage Metering & Billing',
    endpoint: '/api/v2/postis/stripe-usage-metering-self-serve-billing',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f20-${Date.now()}`,
      stripeCustomerId: 'cus_postis_001',
      planTier: 'PRO',
      billingWindow: '2026-12',
      consumedUnits: 1200,
      stripeWebhookPayload: '{"event":"usage.reported"}',
    }),
  },
];

export interface Batch4RecordSummary {
  id: string;
  status: string;
  version: number;
  degradedFallback: boolean;
  latencyMs: number;
}

export interface PostisBatch4WorkspaceProps {
  authToken?: string;
  initialState?: ProdPanelState;
  initialTab?: Batch4FeatureTabConfig['id'];
  initialRecords?: Batch4RecordSummary[];
  initialError?: string;
}

export function PostisBatch4Workspace({
  authToken,
  initialState = 'loading',
  initialTab = 'R12-F16',
  initialRecords = [],
  initialError,
}: PostisBatch4WorkspaceProps) {
  const [credential, setCredential] = useState('');
  const [activeTab, setActiveTab] =
    useState<Batch4FeatureTabConfig['id']>(initialTab);
  const [panelState, setPanelState] = useState<ProdPanelState>(initialState);
  const [records, setRecords] = useState<Batch4RecordSummary[]>(initialRecords);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(initialError);

  const tabConfig =
    BATCH4_TABS.find((t) => t.id === activeTab) ?? BATCH4_TABS[0];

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
        | { data?: Batch4RecordSummary[] }
        | Batch4RecordSummary[];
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
        body: JSON.stringify({
          ...tabConfig.sampleCreatePayload(),
          ...(activeTab === 'R12-F20'
            ? { stripeSignatureHex: credential.trim() }
            : {}),
        }),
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
      data-testid="postis-batch4-workspace"
      data-state={panelState}
      className="rounded-lg border p-4 space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            Postis Production Batch 4 (R12-F16 – R12-F20)
          </h2>
          <p className="text-xs text-gray-500">
            Active: {tabConfig.id} — {tabConfig.title}
          </p>
        </div>
        {activeTab === 'R12-F20' && (
          <label>
            Verified webhook signature
            <input
              type="password"
              autoComplete="off"
              value={credential}
              onChange={(e) => setCredential(e.target.value)}
            />
          </label>
        )}
        <button
          type="button"
          disabled={activeTab === 'R12-F20' && !credential.trim()}
          onClick={() => void handleCreate()}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white"
        >
          Create {tabConfig.id} Record
        </button>
      </header>

      <nav className="flex flex-wrap gap-2" aria-label="Batch 4 features">
        {BATCH4_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setCredential('');
              setActiveTab(tab.id);
            }}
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
        <p data-testid="batch4-loading">Loading {tabConfig.id} records...</p>
      )}
      {panelState === 'empty' && (
        <p data-testid="batch4-empty">No {tabConfig.id} records yet.</p>
      )}
      {panelState === 'error' && (
        <p data-testid="batch4-error" role="alert">
          Error: {errorMsg ?? 'Unable to load records'}
        </p>
      )}
      {panelState === 'degraded' && (
        <p data-testid="batch4-degraded" role="status">
          Degraded fallback active for {tabConfig.id}.
        </p>
      )}

      {records.length > 0 && (
        <ul data-testid="batch4-list" className="divide-y">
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
