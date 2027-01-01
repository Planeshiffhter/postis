'use client';

import { readRevisions } from './activity-stream';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import React, { useCallback, useEffect, useState, useRef } from 'react';

export interface PostisBatchRecord {
  id: string;
  version: number;
  status: string;
  degradedFallback: boolean;
  latencyMs: number;
  auditChecksum?: string;
  payload: Record<string, unknown>;
}

export interface PostisBatchFeatureTab {
  key: string;
  label: string;
  endpoint: string;
  updateStatuses?: string[];
  defaultBody: () => Record<string, unknown>;
}

interface PostisBatchCrudPanelProps {
  testId: string;
  title: string;
  subtitle: string;
  degradedMessage: string;
  tabs: PostisBatchFeatureTab[];
  authToken?: string;
}

function buildHeaders(
  authToken?: string,
  includeJsonContentType = false
): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
}

async function parseErrorDetail(
  res: Response,
  fallback: string
): Promise<string> {
  try {
    const body = (await res.json()) as {
      message?: string;
      error?: { code?: string; message?: string; correlationId?: string };
      code?: string;
    };
    const code = body.error?.code ?? body.code;
    const msg = body.error?.message ?? body.message;
    const corr = body.error?.correlationId;
    if (msg) {
      return `${code ? `[${code}] ` : ''}${msg}${
        corr ? ` (corr: ${corr})` : ''
      }`;
    }
  } catch {
    // ignore non-JSON body
  }
  return `${fallback} (HTTP ${res.status})`;
}

export function PostisBatchCrudPanel({
  testId,
  title,
  subtitle,
  degradedMessage,
  tabs,
  authToken,
}: PostisBatchCrudPanelProps) {
  const org = useUser()?.orgId;
  const streamRef = useRef<AbortController | null>(null);
  const [activeKey, setActiveKey] = useState<string>(tabs[0]?.key ?? '');
  const [records, setRecords] = useState<PostisBatchRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [degradedBanner, setDegradedBanner] = useState<boolean>(false);
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false);
  const [draftJson, setDraftJson] = useState<string>(() =>
    JSON.stringify(tabs[0]?.defaultBody() ?? {}, null, 2)
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStatus, setEditStatus] = useState<string>('');
  const [streamOutput, setStreamOutput] = useState<Record<string, string>>({});

  const activeTab = tabs.find((t) => t.key === activeKey) ?? tabs[0];

  useEffect(
    () => () => streamRef.current?.abort(),
    [activeKey, org, authToken]
  );
  const handleSelectTab = (key: string) => {
    streamRef.current?.abort();
    setStreamOutput({});
    setRecords([]);
    setActiveKey(key);
    const nextTab = tabs.find((t) => t.key === key) ?? tabs[0];
    setDraftJson(JSON.stringify(nextTab.defaultBody(), null, 2));
    setExpandedId(null);
    setEditingId(null);
    setError(null);
  };

  const loadRecords = useCallback(async () => {
    if (!activeTab) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(activeTab.endpoint, {
        method: 'GET',
        credentials: 'include',
        headers: buildHeaders(authToken),
      });
      if (!res.ok) {
        setDegradedBanner(res.status === 503);
        throw new Error(
          await parseErrorDetail(res, `Failed loading ${activeTab.key}`)
        );
      }
      const json = (await res.json()) as
        | { data?: PostisBatchRecord[] }
        | PostisBatchRecord[];
      const rows = Array.isArray(json)
        ? json
        : Array.isArray(json?.data)
        ? json.data
        : [];
      setRecords(rows);
      setDegradedBanner(rows.some((r) => Boolean(r.degradedFallback)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load records');
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [activeTab, authToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadRecords();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRecords]);

  const handleCreate = async (useCustomForm: boolean) => {
    if (!activeTab) return;
    setLoading(true);
    setError(null);
    try {
      let bodyObj: Record<string, unknown>;
      if (useCustomForm) {
        bodyObj = JSON.parse(draftJson) as Record<string, unknown>;
      } else {
        bodyObj = activeTab.defaultBody();
      }
      if (activeKey === 'R12-F76') {
        if (!org)
          throw new Error('Select an active workspace before training.');
        bodyObj.trainingTenantScope = org;
      }
      const res = await fetch(activeTab.endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(authToken, true),
        body: JSON.stringify(bodyObj),
      });
      if (!res.ok) {
        setDegradedBanner(res.status === 503);
        throw new Error(
          await parseErrorDetail(res, `Failed creating ${activeTab.key}`)
        );
      }
      setDraftJson(JSON.stringify(activeTab.defaultBody(), null, 2));
      setShowCreateForm(false);
      await loadRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Create failed');
      setLoading(false);
    }
  };

  const handlePatch = async (rec: PostisBatchRecord) => {
    if (!activeTab || !editStatus.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${activeTab.endpoint}/${rec.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: buildHeaders(authToken, true),
        body: JSON.stringify({
          expectedVersion: rec.version,
          status: editStatus.trim(),
        }),
      });
      if (!res.ok) {
        throw new Error(
          await parseErrorDetail(res, `Failed updating ${activeTab.key}`)
        );
      }
      setEditingId(null);
      await loadRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!activeTab) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${activeTab.endpoint}/${id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildHeaders(authToken),
      });
      if (!res.ok) {
        throw new Error(
          await parseErrorDetail(res, `Failed deleting ${activeTab.key}`)
        );
      }
      await loadRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
      setLoading(false);
    }
  };

  const handleStream = async (id: string) => {
    streamRef.current?.abort();
    const stream = new AbortController();
    streamRef.current = stream;
    setError(null);
    try {
      const res = await fetch(
        '/api/v2/postis/activity/' +
          encodeURIComponent(activeKey) +
          '/' +
          encodeURIComponent(id) +
          '/stream',
        {
          headers: { ...buildHeaders(authToken), Accept: 'text/event-stream' },
          credentials: 'include',
          signal: stream.signal,
        }
      );
      await readRevisions(res, (event) => {
        if (!stream.signal.aborted)
          setStreamOutput({ [id]: event.status + ' · v' + event.version });
      });
    } catch (err) {
      if (!stream.signal.aborted)
        setError(err instanceof Error ? err.message : 'Stream failed');
    }
  };

  return (
    <section
      data-testid={testId}
      className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-600">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {showCreateForm ? 'Hide Form' : `Configure ${activeTab.key}`}
          </button>
          <button
            type="button"
            onClick={() => void handleCreate(false)}
            disabled={loading}
            className="rounded bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            Create {activeTab.key}
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => handleSelectTab(tab.key)}
            className={`rounded px-3 py-1 text-xs font-medium ${
              tab.key === activeKey
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {showCreateForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleCreate(true);
          }}
          className="mb-4 rounded border border-slate-200 bg-slate-50 p-3"
        >
          <label
            htmlFor={`${testId}-payload-input`}
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            {activeTab.key} Request Payload (JSON)
          </label>
          <textarea
            id={`${testId}-payload-input`}
            value={draftJson}
            onChange={(e) => setDraftJson(e.target.value)}
            rows={6}
            className="w-full rounded border border-slate-300 bg-white p-2 font-mono text-xs text-slate-900"
          />
          <div className="mt-2 flex gap-2">
            <button
              type="submit"
              disabled={loading}
              className="rounded bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              Submit {activeTab.key}
            </button>
            <button
              type="button"
              onClick={() =>
                setDraftJson(JSON.stringify(activeTab.defaultBody(), null, 2))
              }
              className="rounded border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Reset Template
            </button>
          </div>
        </form>
      )}

      {degradedBanner && (
        <div
          role="status"
          className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
        >
          {degradedMessage} ({activeTab.key})
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-3 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
        >
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Loading {activeTab.key}...</p>
      ) : records.length === 0 ? (
        <p className="text-sm text-slate-500">
          No records yet for {activeTab.key}. Click &ldquo;Create{' '}
          {activeTab.key}&rdquo; or &ldquo;Configure {activeTab.key}&rdquo; to
          provision one.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {records.map((rec) => {
            const isWormLocked = Boolean(rec.payload?.wormLocked);
            const isExpanded = expandedId === rec.id;
            const isEditing = editingId === rec.id;
            return (
              <li key={rec.id} className="py-2.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs text-slate-500">
                      {rec.id}
                    </span>{' '}
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-800">
                      {rec.status}
                    </span>{' '}
                    <span className="text-xs text-slate-500">
                      v{rec.version} · {rec.latencyMs}ms
                    </span>
                    {isWormLocked && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900">
                        WORM Locked
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : rec.id)}
                      className="text-xs font-medium text-slate-600 hover:underline"
                    >
                      {isExpanded ? 'Hide Details' : 'Details'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(isEditing ? null : rec.id);
                        setEditStatus(rec.status);
                      }}
                      className="text-xs font-medium text-indigo-600 hover:underline"
                    >
                      {isEditing ? 'Cancel Edit' : 'Update'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStream(rec.id)}
                      className="text-xs font-medium text-emerald-700 hover:underline"
                    >
                      Stream SSE
                    </button>
                    <button
                      type="button"
                      disabled={isWormLocked}
                      onClick={() => void handleDelete(rec.id)}
                      className="text-xs font-medium text-rose-600 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Delete
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded bg-slate-50 p-2">
                    <label
                      htmlFor={`edit-status-${rec.id}`}
                      className="text-xs font-medium text-slate-700"
                    >
                      Status (v{rec.version}):
                    </label>
                    <input
                      id={`edit-status-${rec.id}`}
                      type="text"
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => void handlePatch(rec)}
                      className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                    >
                      Save PATCH
                    </button>
                  </div>
                )}

                {isExpanded && (
                  <pre className="mt-2 overflow-x-auto rounded bg-slate-900 p-2 text-xs text-slate-100">
                    {JSON.stringify(rec.payload, null, 2)}
                  </pre>
                )}

                {streamOutput[rec.id] && (
                  <pre className="mt-2 overflow-x-auto rounded border border-emerald-200 bg-emerald-50 p-2 font-mono text-xs text-emerald-950">
                    {streamOutput[rec.id]}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
