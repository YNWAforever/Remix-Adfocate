// Run from the repository root with npx playwright test -c tests/studio-preview/playwright.config.ts
import { defineConfig } from "@playwright/test";
import process from "node:process";

const baseURL = "http://127.0.0.1:4296";
const vite = `"${process.execPath}" node_modules/vite/bin/vite.js`;
const dist = ".codex-tmp/studio-composer-sample";

export default defineConfig({
  testDir: ".",
  testMatch: ["studio-composer.spec.ts", "studio-rewrite.spec.ts", "studio-regenerate.spec.ts", "studio-next-skill.spec.ts", "studio-copy-title.spec.ts", "studio-chat-title.spec.ts", "studio-readable-copy.spec.ts", "studio-find-focus.spec.ts", "studio-welcome-context.spec.ts", "studio-skill-planner.spec.ts", "studio-plan-continue.spec.ts", "studio-plan-recovery.spec.ts", "studio-history-search.spec.ts", "studio-library-search.spec.ts", "studio-brief-reuse.spec.ts", "studio-source-brief.spec.ts", "studio-resume-work.spec.ts", "studio-growth-coach.spec.ts", "studio-growth-experiment.spec.ts", "studio-revision-checklist.spec.ts", "studio-sponsor-kit.spec.ts", "studio-thread-notes.spec.ts", "studio-brief-coach.spec.ts", "studio-memory-hub.spec.ts", "studio-campaign-context.spec.ts", "studio-campaign-plan.spec.ts", "studio-campaign-reply.spec.ts", "studio-campaign-plan-brief.spec.ts"],
  outputDir: "../../.codex-tmp/studio-composer-results",
  workers: 1,
  timeout: 45000,
  expect: { timeout: 15000 },
  use: { baseURL, channel: process.platform === "win32" ? "msedge" : "chromium", locale: "zh-HK" },
  webServer: {
    command: `${vite} build --outDir ${dist} && ${vite} preview --outDir ${dist} --host 127.0.0.1 --port 4296 --strictPort`,
    cwd: "../..",
    env: {
      VERCEL_ENV: "preview", VITE_STUDIO_REVIEW: "true",
      VITE_STUDIO_SHELL: "true", VITE_STUDIO_THREADS: "true",
      VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "",
    },
    url: baseURL, reuseExistingServer: false, timeout: 120000,
  },
});
