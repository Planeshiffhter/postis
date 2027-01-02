'use client';
import { useState, useEffect, useRef, useCallback, FormEvent } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
const base = '/api/v2/postis/viral-hooks';
type Row = {
  id: string;
  version: number;
  status: string;
  payload: {
    topic: string;
    platform: string;
    generationMode: string;
    nodes: Array<{ nodeId: string; body: string }>;
  };
};
function makeRequest(form: HTMLFormElement, actorId: string) {
  const data = new FormData(form);
  const get = (name: string) => String(data.get(name) ?? '').trim();
  const title = get('title');
  const nodes = get('lines')
    .split(/\r?\n/)
    .filter((v) => v.trim())
    .map((body, i) => ({ nodeId: String(i + 1), body }));
  return {
    topic: title,
    platform: get('platform'),
    nodes,
    edges: nodes
      .slice(1)
      .map(({ nodeId: to }, i) => ({ from: nodes[i].nodeId, to })),
  };
}
export function ThreadWorkspace() {
  const user = useUser();
  if (!user?.orgId || !user.id)
    return <p role="alert">Choose a workspace to continue.</p>;
  return (
    <Workspace
      key={user.orgId + ':' + user.id}
      actorId={user.id}
      admin={user.role === 'ADMIN' || user.role === 'SUPERADMIN'}
    />
  );
}
function Workspace({ actorId, admin }: { actorId: string; admin: boolean }) {
  const request = useFetch();
  const [items, setItems] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const active = useRef<AbortController | null>(null);
  const retry = useRef<{ body: string; key: string } | null>(null);
  const run = useCallback(
    async (
      method = 'GET',
      path = '',
      body?: object,
      form?: HTMLFormElement
    ) => {
      active.current?.abort();
      const ctrl = new AbortController();
      active.current = ctrl;
      const signal = ctrl.signal;
      setBusy(true);
      setError('');
      try {
        const access = await request('/api/v2/postis/access/session', {
          signal,
        });
        if (!access.ok) throw new Error('Sign in to access this workspace.');
        const { token } = await access.json();
        if (!token || signal.aborted) throw new Error('Session unavailable.');
        const headers: Record<string, string> = {
          Authorization: 'Bearer ' + token,
        };
        if (method !== 'GET') {
          const encoded = JSON.stringify(body);
          if (method === 'POST') {
            if (retry.current?.body !== encoded)
              retry.current = { body: encoded, key: crypto.randomUUID() };
            headers['Idempotency-Key'] = retry.current.key;
          }
          const response = await request(base + path, {
            method,
            headers,
            body: encoded,
            signal,
          });
          if (!response.ok)
            throw new Error(
              response.status === 409
                ? 'Version or key conflict. Refresh the list.'
                : response.status === 503
                ? 'Service temporarily unavailable. Retry when ready.'
                : 'Request rejected. Check permissions and input.'
            );
          if (signal.aborted) return;
          if (form) {
            retry.current = null;
            form.reset();
          }
          delete headers['Idempotency-Key'];
        }
        const res = await request(base, { headers, signal });
        if (!res.ok)
          throw new Error('Cannot load records. Check access and retry.');
        const result = await res.json();
        if (!signal.aborted) setItems(result.data);
      } catch (e) {
        if (!signal.aborted) {
          setItems([]);
          setError(e instanceof Error ? e.message : 'Connection failed.');
        }
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    },
    [request]
  );
  useEffect(() => {
    let disposed = false;
    void Promise.resolve().then(() => {
      if (!disposed) return run();
    });
    return () => {
      disposed = true;
      active.current?.abort();
    };
  }, [run]);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    void run('POST', '', makeRequest(form, actorId), form);
  }
  return (
    <section aria-label="Thread studio" className="p-6 space-y-4">
      <h1 className="text-xl font-semibold">Thread studio</h1>
      {busy && <p role="status">Loading workspace…</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy} onClick={() => void run()}>
        {error ? 'Retry' : 'Refresh list'}
      </button>
      {
        <form onSubmit={submit}>
          <fieldset
            disabled={busy}
            className="grid gap-3 max-w-xl [&_label]:grid [&_input]:rounded [&_input]:border [&_textarea]:border"
          >
            <label>
              Topic
              <input required name="title" />
            </label>
            <label>
              Platform
              <select name="platform">
                <option>x</option>
                <option>linkedin</option>
                <option>threads</option>
                <option>bluesky</option>
              </select>
            </label>
            <label>
              Thread posts, one per line
              <textarea rows={5} required name="lines" />
            </label>
            <button
              className="rounded bg-indigo-700 px-4 py-2 text-white"
              type="submit"
            >
              Save draft
            </button>
          </fieldset>
        </form>
      }
      {!busy && !error && !items.length && <p>No records yet.</p>}
      <ul className="space-y-3">
        {items.map((row) => (
          <li className="rounded border p-4 space-y-2" key={row.id}>
            <h2>
              {row.payload.topic +
                ' · ' +
                row.payload.platform +
                ' · ' +
                row.payload.generationMode}
            </h2>
            <p>
              {row.status} · v{row.version}
            </p>
            <ol>
              {row.payload.nodes.map((node) => (
                <li key={node.nodeId}>{node.body}</li>
              ))}
            </ol>
            <form
              key={row.version}
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const { topic, nodes, edges } = makeRequest(form, actorId);
                void run('PATCH', '/' + row.id, {
                  expectedVersion: row.version,
                  topic,
                  nodes,
                  edges,
                });
              }}
            >
              <label>
                Revise topic
                <input
                  required
                  name="title"
                  maxLength={300}
                  defaultValue={row.payload.topic}
                />
              </label>
              <label>
                Edit thread order and content
                <textarea
                  required
                  name="lines"
                  rows={4}
                  defaultValue={row.payload.nodes
                    .map((node) => node.body)
                    .join('\n')}
                />
              </label>
              <button disabled={busy} type="submit">
                Save revision
              </button>
            </form>
            {admin && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run('PATCH', '/' + row.id, {
                    expectedVersion: row.version,
                    ...{
                      status: row.status === 'APPROVED' ? 'DRAFT' : 'APPROVED',
                    },
                  })
                }
              >
                {row.status === 'APPROVED' ? 'Reopen' : 'Approve'}
              </button>
            )}
            {admin && (
              <button
                className="ml-4"
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Delete this record?'))
                    void run('DELETE', '/' + row.id);
                }}
              >
                Delete
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
