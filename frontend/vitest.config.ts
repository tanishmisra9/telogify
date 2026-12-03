import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import pkg from './package.json' with { type: 'json' }

// Kept separate from vite.config.ts so the production `tsc` build never typechecks the
// `test` key (vitest bundles a different vite version than the app's).
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) }, // mirrors vite.config.ts
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  test: {
    // Pure lib functions only; JSX compiles to plain objects, so no DOM is needed.
    environment: 'node',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
})
