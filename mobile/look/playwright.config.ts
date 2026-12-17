import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'look.spec.ts',
  timeout: 15 * 60_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://127.0.0.1:${process.env.LOOK_PORT || 8081}` },
})
