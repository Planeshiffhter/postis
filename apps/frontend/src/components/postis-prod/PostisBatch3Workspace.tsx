'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ProdPanelState } from './panel-state';

export interface Batch3FeatureTabConfig {
  id: 'R12-F11' | 'R12-F12' | 'R12-F13' | 'R12-F14' | 'R12-F15';
  title: string;
  endpoint: string;
  sampleCreatePayload: () => Record<string, unknown>;
}

const BATCH3_TABS: Batch3FeatureTabConfig[] = [
  {
    id: 'R12-F11',
    title: 'R07 Telemetry & SLO Metering',
    endpoint: '/api/v2/postis/r07-telemetry-error-usage-metering-hook',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f11-${Date.now()}`,
      serviceName: 'postis-api',
      traceId: `trace-${Date.now()}`,
      spanName: 'POST /publish',
      latencyMs: 120,
      hasError: false,
      costUsd: 0.05,
      cpuOverheadPct: 0.8,
      usageUnits: 10,
    }),
  },
  {
    id: 'R12-F12',
    title: 'Typed MCP Gateway',
    endpoint: '/api/v2/postis/typed-mcp-server-tool-schema-contract',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f12-${Date.now()}`,
      toolName: 'posts.list',
      capabilityScope: 'posts:read',
      riskLevel: 'READ_ONLY',
      toolSchema: {
        required: ['channel'],
        properties: { channel: 'string' },
        additionalProperties: false,
      },
      arguments: { channel: 'linkedin' },
    }),
  },
  {
    id: 'R12-F13',
    title: 'R03 CloudEvents Workflow Bridge',
    endpoint: '/api/v2/postis/r03-cloudevents-durable-workflow-bridge',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f13-${Date.now()}`,
      workflowName: 'publish-syndication',
      targetWebhookUrl: 'https://n8n.example.com/webhook/postis',
      eventType: 'com.meridian.r12.post.published',
      workflowSteps: [
        { id: 'validate', dependsOn: [] },
        { id: 'dispatch', dependsOn: ['validate'] },
      ],
    }),
  },
  {
    id: 'R12-F14',
    title: 'R24 Hybrid Lexical-Vector Search',
    endpoint: '/api/v2/postis/r24-hybrid-lexical-vector-search-adapter',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f14-${Date.now()}`,
      indexName: 'posts-v1',
      query: 'launch video hook',
      queryEmbedding: [0.9, 0.1, 0.2],
      checkpointCursor: `cursor-${Date.now()}`,
      documents: [
        {
          docId: 'doc-1',
          text: 'viral launch video hook strategy',
          embedding: [0.88, 0.12, 0.18],
        },
      ],
    }),
  },
  {
    id: 'R12-F15',
    title: 'Automated Contract & Load CI Suite',
    endpoint: '/api/v2/postis/automated-contract-load-regression-ci-suite',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f15-${Date.now()}`,
      pipelineRunId: `run-${Date.now()}`,
      branchName: 'prod/batch-3-r12-f11-f15',
      baselineSchemaHash: 'baseline-sha256',
      currentOpenApiSchema: '{"openapi":"3.1.0"}',
      idorFuzzCasesRun: 120,
      idorViolations: 0,
      loadP95Ms: 38,
      pipelineRuntimeMs: 142000,
    }),
  },
];

export interface Batch3RecordSummary {
  id: string;
  status: string;
  version: number;
  degradedFallback: boolean;
  latencyMs: number;
}

export interface PostisBatch3WorkspaceProps {
  authToken?: string;
  initialState?: ProdPanelState;
  initialTab?: Batch3FeatureTabConfig['id'];
  initialRecords?: Batch3RecordSummary[];
  initialError?: string;
}

export function PostisBatch3Workspace({
  authToken,
  initialState = 'loading',
  initialTab = 'R12-F11',
  initialRecords = [],
  initialError,
}: PostisBatch3WorkspaceProps) {
  const [credential, setCredential] = useState('');
  const [activeTab, setActiveTab] =
    useState<Batch3FeatureTabConfig['id']>(initialTab);
  const [panelState, setPanelState] = useState<ProdPanelState>(initialState);
  const [records, setRecords] = useState<Batch3RecordSummary[]>(initialRecords);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(initialError);

  const tabConfig =
    BATCH3_TABS.find((t) => t.id === activeTab) ?? BATCH3_TABS[0];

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
        | { data?: Batch3RecordSummary[] }
        | Batch3RecordSummary[];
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
          ...(activeTab === 'R12-F12'
            ? { capabilityToken: credential.trim() }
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
      data-testid="postis-batch3-workspace"
      data-state={panelState}
      className="rounded-lg border p-4 space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            Postis Production Batch 3 (R12-F11 – R12-F15)
          </h2>
          <p className="text-xs text-gray-500">
            Active: {tabConfig.id} — {tabConfig.title}
          </p>
        </div>
        {activeTab === 'R12-F12' && (
          <label>
            MCP capability token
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
          disabled={activeTab === 'R12-F12' && !credential.trim()}
          onClick={() => void handleCreate()}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white"
        >
          Create {tabConfig.id} Record
        </button>
      </header>

      <nav className="flex flex-wrap gap-2" aria-label="Batch 3 features">
        {BATCH3_TABS.map((tab) => (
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
        <p data-testid="batch3-loading">Loading {tabConfig.id} records...</p>
      )}
      {panelState === 'empty' && (
        <p data-testid="batch3-empty">No {tabConfig.id} records yet.</p>
      )}
      {panelState === 'error' && (
        <p data-testid="batch3-error" role="alert">
          Error: {errorMsg ?? 'Unable to load records'}
        </p>
      )}
      {panelState === 'degraded' && (
        <p data-testid="batch3-degraded" role="status">
          Degraded fallback active for {tabConfig.id}.
        </p>
      )}

      {records.length > 0 && (
        <ul data-testid="batch3-list" className="divide-y">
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
