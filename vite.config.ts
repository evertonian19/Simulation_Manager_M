import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // game simulations are CPU heavy; parallel test files can push single tests past the 5s default
  test: { testTimeout: 30000 },
})
