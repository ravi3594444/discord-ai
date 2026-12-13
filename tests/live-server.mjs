// Preloaded only by the isolated test server. No credential or service override
// exists in the application build. All outbound network access is local.
import { setTimeout as wait } from 'node:timers/promises';

const fetchLocal = globalThis.fetch;
let firstWrite = true;
globalThis.fetch = async (input, init) => {
  const url = new URL(input.url || String(input));
  if (url.href === 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com') {
    process.send('jwks');
    return Response.json(JSON.parse(process.env.TEST_KEYS));
  }
  if (url.hostname === 'relay.example.workers.dev') {
    const destination = new URL(url.pathname, process.env.LOCAL_WORKER);
    if (url.pathname.endsWith('/state') && (init?.method || input.method) === 'POST' && firstWrite) {
      firstWrite = false;
      await wait(1800);
    }
    return fetchLocal(input.url ? new Request(destination, input) : destination, init);
  }
  if (url.hostname === '127.0.0.1') return fetchLocal(input, init);
  process.send('unexpected ' + url.hostname);
  throw new Error('Unexpected server network request during test');
};
