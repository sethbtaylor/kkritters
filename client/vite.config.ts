import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// KK_API points the dev proxy at another API (e.g. a throwaway one on a copy of the database).
const api = process.env.KK_API ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Same-origin in dev, so the session cookie just works.
    proxy: {
      '/api': api,
      '/socket.io': { target: api, ws: true },
    },
  },
  build: {
    // Keep hashed bundles apart from swappable art in public/assets.
    assetsDir: '_app',
  },
});
