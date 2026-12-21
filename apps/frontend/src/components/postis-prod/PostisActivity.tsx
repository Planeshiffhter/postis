'use client';

import { useEffect, useState } from 'react';
import { useFetch } from '@gitroom/helpers/utils/custom.fetch';
import { useUser } from '@gitroom/frontend/components/layout/user.context';
import { readRevisions } from './activity-stream';

type Row = {
  entity_id: string;
  feature_id: string;
  status: string;
  version: number;
  created_at: string;
};
const base = '/api/v2/postis';
export function PostisActivity() {
  const user = useUser();
  return <WorkspaceActivity key={user?.orgId} />;
}

function WorkspaceActivity() {
  const request = useFetch();
  const [attempt, retry] = useState(0);
  const [selected, choose] = useState('');
  const [state, set] = useState<{
    rows?: Row[];
    error?: string;
    live?: string;
    degraded?: boolean;
  }>({});
  useEffect(() => {
    const abort = new AbortController();
    const signal = abort.signal;
    const run = async () => {
      set({});
      const access = await request(base + '/access/session', { signal });
      if (signal.aborted) return;
      if (!access.ok)
        throw new Error('Sign in again to see workspace activity.');
      const { token } = await access.json();
      if (!token) throw new Error('Session unavailable.');
      const options = { signal, headers: { Authorization: 'Bearer ' + token } };
      const res = await request(base + '/activity', options);
      if (signal.aborted) return;
      if (res.status === 503 || res.status === 429) {
        set({ degraded: true });
        return;
      }
      if (!res.ok) throw new Error('Could not retrieve activity.');
      const rows: Row[] = await res.json();
      if (signal.aborted) return;
      set({ rows });
      if (
        selected &&
        rows.some((r) => r.feature_id + '/' + r.entity_id === selected)
      ) {
        const [feature, id] = selected.split('/');
        const stream = await request(
          base +
            '/activity/' +
            encodeURIComponent(feature) +
            '/' +
            encodeURIComponent(id) +
            '/stream',
          {
            signal,
            headers: { ...options.headers, Accept: 'text/event-stream' },
          }
        );
        await readRevisions(stream, (r) => {
          if (!signal.aborted)
            set({ rows, live: r.status + ' · v' + r.version });
        });
      }
    };
    void run().catch((err) => {
      if (!signal.aborted)
        set({
          error: err instanceof Error ? err.message : 'Connection failed.',
        });
    });
    return () => abort.abort();
  }, [attempt, request, selected]);
  return (
    <section className="p-6" aria-labelledby="activity-title">
      <header className="flex items-center justify-between">
        <h1 id="activity-title" className="text-xl font-semibold">
          Workspace activity
        </h1>
        <button
          type="button"
          className="rounded border px-3 py-2"
          onClick={() => retry((n) => n + 1)}
        >
          Refresh
        </button>
      </header>
      {state.error ? (
        <p role="alert">{state.error}</p>
      ) : state.degraded ? (
        <p role="status">Updates are temporarily limited. Retry in a moment.</p>
      ) : !state.rows ? (
        <p role="status">Loading activity…</p>
      ) : !state.rows.length ? (
        <p role="status">No changes yet for the enabled features.</p>
      ) : (
        <>
          <p className="my-3">
            Select a record to follow live changes. Showing the last 50
            revisions.
          </p>
          {selected &&
            state.rows.some(
              (r) => r.feature_id + '/' + r.entity_id === selected
            ) && (
              <p role="status">
                {selected} · {state.live ?? 'Connecting…'}{' '}
                <button onClick={() => choose('')}>Stop updates</button>
              </p>
            )}
          <ul>
            {state.rows.map((r) => (
              <li
                className="py-2 border-b"
                key={r.feature_id + r.entity_id + r.version}
              >
                <button
                  type="button"
                  className="text-left"
                  onClick={() => choose(r.feature_id + '/' + r.entity_id)}
                >
                  {r.feature_id} · {r.entity_id} · {r.status} · v{r.version}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
