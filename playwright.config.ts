import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/*.pw.ts",
  webServer: {
    env: {
      VITE_SUPABASE_URL: "https://campus.test",
      VITE_SUPABASE_PUBLISHABLE_KEY: "test-key",
      VITE_API_URL: "http://127.0.0.1:5190",
    },
    command: "pnpm dev --host 127.0.0.1 --port 5190 --strictPort",
    url: "http://127.0.0.1:5190",
  },
  use: {
    baseURL: "http://127.0.0.1:5190",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { viewport: { width: 375, height: 812 } } },
  ],
});
