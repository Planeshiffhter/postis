'use client';
import { useState, useEffect, useRef, useCallback, FormEvent } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
const base = '/api/v2/postis/social-inbox-triage';
type Row = {
  id: string;
  version: number;
  status: string;
  payload: { clusterTitle: string; priority: string; messageIds: string[] };
};
function makeRequest(form: HTMLFormElement, actorId: string) {
  const data = new FormData(form);
  const get = (name: string) => String(data.get(name) ?? '').trim();
  const title = get('title');
  return {
    clusterTitle: title,
    messages: [
      {
        messageId: get('messageId'),
        authorHandle: get('sender'),
        channel: get('channel'),
        body: get('message'),
      },
    ],
  };
}
export function InboxWorkspace() {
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
    <section aria-label="Shared inbox" className="p-6 space-y-4">
      <h1 className="text-xl font-semibold">Shared inbox</h1>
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
              Conversation
              <input required name="title" />
            </label>
            <label>
              Channel
              <input required name="channel" />
            </label>
            <label>
              Provider message ID
              <input required name="messageId" />
            </label>
            <label>
              Sender
              <input required name="sender" />
            </label>
            <label>
              Message
              <textarea required name="message" maxLength={5000} />
            </label>
            <button
              className="rounded bg-indigo-700 px-4 py-2 text-white"
              type="submit"
            >
              Add conversation
            </button>
          </fieldset>
        </form>
      }
      {!busy && !error && !items.length && <p>No records yet.</p>}
      <ul className="space-y-3">
        {items.map((row) => (
          <li className="rounded border p-4 space-y-2" key={row.id}>
            <h2>{row.payload.clusterTitle + ' · ' + row.payload.priority}</h2>
            <p>
              {row.status} · v{row.version}
            </p>
            <p>{row.payload.messageIds.length} messages</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const data = new FormData(form);
                void run(
                  'POST',
                  '/' + row.id + '/replies',
                  { messageId: data.get('messageId'), text: data.get('text') },
                  form
                );
              }}
            >
              <label>
                Reply to
                <select name="messageId">
                  {row.payload.messageIds.map((id) => (
                    <option key={id}>{id}</option>
                  ))}
                </select>
              </label>
              <label>
                Reply
                <textarea required name="text" maxLength={5000} />
              </label>
              <button type="submit" disabled={busy}>
                Send reply
              </button>
            </form>
            {
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run('PATCH', '/' + row.id, {
                    expectedVersion: row.version,
                    ...{
                      status:
                        row.status === 'OPEN'
                          ? 'IN_PROGRESS'
                          : row.status === 'IN_PROGRESS'
                          ? 'RESOLVED'
                          : 'OPEN',
                    },
                  })
                }
              >
                {row.status === 'OPEN'
                  ? 'Assign to triage'
                  : row.status === 'IN_PROGRESS'
                  ? 'Resolve'
                  : 'Reopen'}
              </button>
            }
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
