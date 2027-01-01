// Adapted from qa/support.mjs in PR #83. Check before applying migrations.
for (const [name, protocol] of [
  ['DATABASE_URL', 'postgresql:'],
  ['REDIS_URL', 'redis:'],
]) {
  const url = new URL(process.env[name]);
  if (
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.protocol !== protocol ||
    url.search ||
    (name === 'DATABASE_URL' && !/^\/[a-zA-Z0-9_]+_test$/.test(url.pathname))
  ) {
    throw new Error(
      'Expected a disposable loopback service for ' +
        name +
        ' (database name must end in _test)'
    );
  }
}
