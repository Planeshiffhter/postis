'use client';
import { useState, useEffect, useRef, useCallback, FormEvent } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
const base = '/api/v2/postis/short-form-video';
type Row = {
  id: string;
  version: number;
  status: string;
  payload: { title: string; durationSec: number; aspectRatio: string };
};
function makeRequest(form: HTMLFormElement, actorId: string) {
  const data = new FormData(form);
  const get = (name: string) => String(data.get(name) ?? '').trim();
  const title = get('title');
  return {
    title,
    aspectRatio: get('aspect'),
    scenes: get('lines')
      .split(/\r?\n/)
      .filter((v) => v.trim())
      .map((caption) => ({ caption, durationSec: Number(get('seconds')) })),
  };
}
export function SceneWorkspace() {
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
    <section aria-label="Video scenes" className="p-6 space-y-4">
      <h1 className="text-xl font-semibold">Video scenes</h1>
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
              Video title
              <input required name="title" />
            </label>
            <label>
              Frame
              <select name="aspect">
                <option>9:16</option>
                <option>1:1</option>
                <option>16:9</option>
              </select>
            </label>
            <label>
              Scene captions, one per line
              <textarea rows={4} required name="lines" />
            </label>
            <label>
              Seconds per scene
              <input
                type="number"
                min="1"
                max="60"
                required
                name="seconds"
                defaultValue={5}
              />
            </label>
            <button
              className="rounded bg-indigo-700 px-4 py-2 text-white"
              type="submit"
            >
              Queue render
            </button>
          </fieldset>
        </form>
      }
      {!busy && !error && !items.length && <p>No records yet.</p>}
      <ul className="space-y-3">
        {items.map((row) => (
          <li className="rounded border p-4 space-y-2" key={row.id}>
            <h2>
              {row.payload.title +
                ' · ' +
                row.payload.durationSec +
                ' s · ' +
                row.payload.aspectRatio}
            </h2>
            <p>
              {row.status} · v{row.version}
            </p>
            {row.status === 'READY' && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const session = await request(
                      '/api/v2/postis/access/session'
                    );
                    const { token } = await session.json();
                    const res = await request(
                      base + '/' + row.id + '/download',
                      { headers: { Authorization: 'Bearer ' + token } }
                    );
                    if (!res.ok) throw new Error();
                    const { data } = await res.json();
                    if (!data.url.startsWith('https://')) throw new Error();
                    window.location.assign(data.url);
                  } catch {
                    setError('Video is unavailable. Refresh and try again.');
                  }
                }}
              >
                Download video
              </button>
            )}
            {row.status === 'FAILED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run('PATCH', '/' + row.id, {
                    expectedVersion: row.version,
                    ...{ status: 'QUEUED' },
                  })
                }
              >
                {'Retry render'}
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
