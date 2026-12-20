'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ProdPanelState } from './SocialSchedulerPanel';

export interface Batch6FeatureTabConfig {
  id: 'R12-F26' | 'R12-F27' | 'R12-F28' | 'R12-F29' | 'R12-F30';
  title: string;
  endpoint: string;
  sampleCreatePayload: () => Record<string, unknown>;
}

const BATCH6_TABS: Batch6FeatureTabConfig[] = [
  {
    id: 'R12-F26',
    title: 'R25 Branded Email Edge & Reply Pipe',
    endpoint: '/api/v2/postis/r25-branded-email-edge-inbound-reply-pipe',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f26-${Date.now()}`,
      senderDomain: 'mail.postis.io',
      recipientEmail: 'ops@meridian.dev',
      direction: 'OUTBOUND',
      mtaStsMode: 'enforce',
      subject: 'Weekly Campaign Digest',
    }),
  },
  {
    id: 'R12-F27',
    title: 'SSO (SAML/OIDC), SCIM & Audit Log',
    endpoint: '/api/v2/postis/sso-saml-oidc-scim-immutable-audit-log',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f27-${Date.now()}`,
      idpProtocol: 'oidc',
      idpIssuerUrl: 'https://sso.meridian.dev/oauth2',
      scimGroups: ['postis-admins', 'social-editors'],
    }),
  },
  {
    id: 'R12-F28',
    title: 'R42 LightRAG Multi-Hop Graph RAG',
    endpoint: '/api/v2/postis/r42-lightrag-multi-hop-context-enrichment',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f28-${Date.now()}`,
      corpusNamespace: 'brand-playbook-v1',
      entities: ['Campaign', 'Hook', 'Metric'],
      edges: [
        { from: 'Campaign', to: 'Hook', relation: 'CONTAINS' },
        { from: 'Hook', to: 'Metric', relation: 'DRIVES' },
      ],
      hopDepth: 2,
      enforceAcyclic: true,
    }),
  },
  {
    id: 'R12-F29',
    title: 'R02 Multilingual TTS & R10 Voice Mode',
    endpoint: '/api/v2/postis/r02-multilingual-tts-r10-voice-command-mode',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f29-${Date.now()}`,
      locale: 'en-US',
      voiceProfile: 'studio-warm-v2',
      codec: 'opus',
      vadThreshold: 0.55,
      transcriptText: 'Schedule our launch video for Friday at 9 AM.',
      estimatedTtfaMs: 145,
    }),
  },
  {
    id: 'R12-F30',
    title: 'R34 Neural OCR & R43 Attachment Ingest',
    endpoint: '/api/v2/postis/r34-neural-ocr-r43-attachment-ingestion',
    sampleCreatePayload: () => ({
      idempotencyKey: `ui-f30-${Date.now()}`,
      filename: 'q4-media-kit.pdf',
      mimeType: 'application/pdf',
      pageCount: 4,
      confidenceScore: 0.93,
      extractedMarkdown: '| Channel | Reach |\n| --- | --- |\n| X | 120k |',
      wordBoundingBoxCount: 420,
      msPerPage: 112,
    }),
  },
];

export interface Batch6RecordSummary {
  id: string;
  status: string;
  version: number;
  degradedFallback: boolean;
  latencyMs: number;
}

export interface PostisBatch6WorkspaceProps {
  authToken?: string;
  initialState?: ProdPanelState;
  initialTab?: Batch6FeatureTabConfig['id'];
  initialRecords?: Batch6RecordSummary[];
  initialError?: string;
}

export function PostisBatch6Workspace({
  authToken,
  initialState = 'loading',
  initialTab = 'R12-F26',
  initialRecords = [],
  initialError,
}: PostisBatch6WorkspaceProps) {
  const [activeTab, setActiveTab] =
    useState<Batch6FeatureTabConfig['id']>(initialTab);
  const [panelState, setPanelState] = useState<ProdPanelState>(initialState);
  const [records, setRecords] = useState<Batch6RecordSummary[]>(initialRecords);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(initialError);

  const tabConfig =
    BATCH6_TABS.find((t) => t.id === activeTab) ?? BATCH6_TABS[0];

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
        | { data?: Batch6RecordSummary[] }
        | Batch6RecordSummary[];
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
      data-testid="postis-batch6-workspace"
      data-state={panelState}
      className="rounded-lg border p-4 space-y-4"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">
            Postis Production Batch 6 (R12-F26 – R12-F30)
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

      <nav className="flex flex-wrap gap-2" aria-label="Batch 6 features">
        {BATCH6_TABS.map((tab) => (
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
        <p data-testid="batch6-loading">Loading {tabConfig.id} records...</p>
      )}
      {panelState === 'empty' && (
        <p data-testid="batch6-empty">No {tabConfig.id} records yet.</p>
      )}
      {panelState === 'error' && (
        <p data-testid="batch6-error" role="alert">
          Error: {errorMsg ?? 'Unable to load records'}
        </p>
      )}
      {panelState === 'degraded' && (
        <p data-testid="batch6-degraded" role="status">
          Degraded fallback active for {tabConfig.id}.
        </p>
      )}

      {records.length > 0 && (
        <ul data-testid="batch6-list" className="divide-y">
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
