import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  use: { baseURL: 'http://127.0.0.1:4173', reducedMotion: 'reduce' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    // PW_REUSE_SERVER=1 时复用已在跑的 dev server（多人并行迁移时共用一个端口）；默认每次全新启动
    reuseExistingServer: Boolean(process.env.PW_REUSE_SERVER),
  },
})
