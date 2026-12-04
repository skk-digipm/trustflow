import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { demoBackendPlugin } from './server/demoBackendPlugin.ts'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  plugins: [react(), demoBackendPlugin()],
  server: { strictPort: true, port: 5173 },
})
