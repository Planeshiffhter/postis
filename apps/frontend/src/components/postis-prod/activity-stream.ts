type Revision = { version: number; status: string };
export async function readRevisions(
  response: Response,
  onChange: (event: Revision) => void
) {
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get('content-type')?.startsWith('text/event-stream')
  ) {
    throw new Error('Live updates unavailable (' + response.status + ').');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '',
    previous = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) throw new Error('Stream closed. Refresh to reconnect.');
      buffer = (buffer + decoder.decode(part.value, { stream: true })).replace(
        /\r\n/g,
        '\n'
      );
      for (
        let boundary = buffer.indexOf('\n\n');
        boundary >= 0;
        boundary = buffer.indexOf('\n\n')
      ) {
        const lines = buffer.slice(0, boundary).split('\n');
        buffer = buffer.slice(boundary + 2);
        if (!lines.some((line) => /^event:\s*revision$/.test(line))) continue;
        const row: Revision = JSON.parse(
          lines
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5))
            .join('\n')
        );
        if (
          !Number.isSafeInteger(row?.version) ||
          typeof row?.status !== 'string'
        )
          throw new Error('Invalid revision');
        if (row.version > previous) {
          previous = row.version;
          onChange(row);
        }
        if (row.status === 'DELETED') return;
      }
      if (buffer.length > 65536) throw new Error('Invalid event size');
    }
  } finally {
    await reader.cancel();
  }
}
