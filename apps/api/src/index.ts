import { createApp } from './app.ts';
import { createSyncStore } from './store.ts';

const port = Number(process.env.PORT ?? 8787);
const store = createSyncStore();
const app = createApp({
  store,
  authToken: process.env.API_AUTH_TOKEN || undefined,
});

console.log(`@lenguage/api listening on http://localhost:${port} (store: ${store.backend})`);

export default {
  port,
  fetch: app.fetch,
};
