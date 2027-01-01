'use client';
import { useState, useEffect, useRef, useCallback, FormEvent } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
const base = '/api/v2/postis/rebac';
type Row = {
  id: string;
  version: number;
  status: string;
  payload: { objectType: string; objectId: string; relation: string };
};
function makeRequest(form: HTMLFormElement, actorId: string) {
  const data = new FormData(form);
  const get = (name: string) => String(data.get(name) ?? '').trim();
  const title = get('title');
  return {
    objectId: title,
    subject: actorId,
    objectType: get('type'),
    relation: get('permission'),
  };
}
export function RebacWorkspace() {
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
    <section aria-label="Object permissions" className="p-6 space-y-4">
      <h1 className="text-xl font-semibold">Object permissions</h1>
      <p>
        Each check reads current permissions. Revoking a saved decision
        invalidates its replay key. Change the relationship in Authzed to
        withdraw access.
      </p>
      {busy && <p role="status">Loading workspace…</p>}
      {error && <p role="alert">{error}</p>}
      <button type="button" disabled={busy} onClick={() => void run()}>
        {error ? 'Retry' : 'Refresh list'}
      </button>
      {admin && (
        <form onSubmit={submit}>
          <fieldset
            disabled={busy}
            className="grid gap-3 max-w-xl [&_label]:grid [&_input]:rounded [&_input]:border [&_textarea]:border"
          >
            <label>
              Object ID
              <input required name="title" />
            </label>
            <label>
              Resource type
              <input
                required
                name="type"
                pattern="[a-z][a-z0-9_]{1,62}[a-z0-9]"
              />
            </label>
            <label>
              Permission
              <select name="permission">
                <option>read</option>
                <option>write</option>
                <option>approve</option>
                <option>admin</option>
              </select>
            </label>
            <button
              className="rounded bg-indigo-700 px-4 py-2 text-white"
              type="submit"
            >
              Check permission
            </button>
          </fieldset>
        </form>
      )}
      {!busy && !error && !items.length && <p>No records yet.</p>}
      <ul className="space-y-3">
        {items.map((row) => (
          <li className="rounded border p-4 space-y-2" key={row.id}>
            <h2>
              {row.payload.objectType +
                ' / ' +
                row.payload.objectId +
                ' · ' +
                row.payload.relation}
            </h2>
            <p>
              {row.status} · v{row.version}
            </p>
            {admin && row.status !== 'REVOKED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run('PATCH', '/' + row.id, {
                    expectedVersion: row.version,
                    ...{ status: 'REVOKED' },
                  })
                }
              >
                {'Revoke record'}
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
