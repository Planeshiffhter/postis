import { readRevisions } from '../../apps/frontend/src/components/postis-prod/activity-stream';
import { enabledFeatures } from '@gitroom/backend/api/routes/prod-batch1/postis-runtime';
import {
  parseZodOrThrow,
  CreateSocialScheduleSchema,
} from '@gitroom/backend/api/routes/prod-batch1/batch1.schemas';
import { executeAuthorized } from '@gitroom/backend/api/routes/prod-batch1/batch1-http.util';
import { PostisAuthGuard } from '@gitroom/nestjs-libraries/security/postis-auth-guard';

function events(frames: string[]) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const f of frames) controller.enqueue(new TextEncoder().encode(f));
        controller.close();
      },
    }),
    { headers: { 'content-type': 'text/event-stream' } }
  );
}
it('handles fragmented frames, duplicate versions and terminal deletion', async () => {
  const emit = jest.fn();
  await readRevisions(
    events([
      'event: revi',
      'sion\r\ndata: {"version":1,"status":"OK"}\r',
      '\n\r\n',
      'event: heartbeat\ndata: {}\n\nevent: revision\ndata: {"version":1,"status":"OK"}\n\n',
      'event: revision\ndata: {"version":2,"status":"DELETED"}\n\n',
    ]),
    emit
  );
  expect(emit.mock.calls).toEqual([
    [{ version: 1, status: 'OK' }],
    [{ version: 2, status: 'DELETED' }],
  ]);
});
it('rejects a JSON wrapper, malformed stream and premature close', async () => {
  await expect(readRevisions(new Response('{}'), jest.fn())).rejects.toThrow(
    'unavailable'
  );
  await expect(
    readRevisions(events(['event: revision\ndata: {}\n\n']), jest.fn())
  ).rejects.toThrow('Invalid revision');
  await expect(readRevisions(events([]), jest.fn())).rejects.toThrow('Refresh');
});
it('limits the registry to explicitly enabled feature IDs', () => {
  const old = process.env;
  try {
    process.env = {
      ...old,
      POSTIS_ENABLED_FEATURES: 'R12-F01, R12-F80, R12-F01',
    };
    expect(enabledFeatures()).toEqual(['R12-F01', 'R12-F80']);
    process.env.POSTIS_ENABLED_FEATURES = 'R12-F81';
    expect(() => enabledFeatures()).toThrow();
    delete process.env.POSTIS_ENABLED_FEATURES;
    expect(enabledFeatures()).toEqual([]);
  } finally {
    process.env = old;
  }
});
it('denies unauthenticated work before invoking a handler and validates the schema', async () => {
  const action = jest.fn();
  await expect(
    executeAuthorized(
      new PostisAuthGuard(),
      { headers: {} },
      'editor',
      undefined,
      201,
      action
    )
  ).rejects.toMatchObject({ status: 401 });
  expect(action).not.toHaveBeenCalled();
  expect(() =>
    parseZodOrThrow(CreateSocialScheduleSchema, { networks: [] })
  ).toThrow();
});
