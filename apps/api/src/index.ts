import { assertSafeServerConfig, createApp, resolveHostname } from './app.ts';
import { createSyncStore } from './store.ts';

try {
  assertSafeServerConfig(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

const port = Number(process.env.PORT ?? 8787);
const hostname = resolveHostname(process.env);
const store = createSyncStore();
const app = createApp({
  store,
  authToken: process.env.API_AUTH_TOKEN || undefined,
});

console.log(`@lenguage/api listening on http://${hostname}:${port} (store: ${store.backend})`);

export default {
  port,
  hostname,
  fetch: app.fetch,
};
