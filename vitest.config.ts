import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

const integration = process.env.RUN_INTEGRATION === "1";

export default defineConfig({
  // Only this app's tsconfig: skip searching worktrees/ and other checkouts for more.
  plugins: [tsconfigPaths({ projects: ["./tsconfig.json"] })],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/test/setup.ts"],
    include: ["server/**/*.test.ts", "src/**/*.test.ts?(x)", "scripts/**/*.test.ts"],
    exclude: integration ? [] : ["server/test/rls.test.ts"],
    // Integration setup/teardown hooks do many sequential DB round-trips (cleanup,
    // seed creator+mission, join, submit). The 10s default hook timeout is too tight
    // on a slow local stack; give them headroom (no effect on the fast unit suites).
    ...(integration ? { hookTimeout: 45000, testTimeout: 30000 } : {}),
    env: {
      VITE_SUPABASE_URL: "https://placeholder.supabase.co",
      VITE_SUPABASE_ANON_KEY: "placeholder-anon-key",
      // Component tests exercise the full login UI (WhatsApp + Google + email).
      VITE_ENABLE_WHATSAPP: "true",
      VITE_ENABLE_GOOGLE: "true",
      // Local preview flags must not change test routing; tests opt in explicitly.
      VITE_STUDIO_SHELL: "false",
      VITE_STUDIO_THREADS: "false",
      VITE_PUBLIC_MISSION_PREVIEW: "false",
      VITE_STUDIO_SKILL_PLANNER_PREVIEW: "false",
      VITE_STUDIO_FIXTURE: "false",
    },
  },
});
