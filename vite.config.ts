import { defineConfig, loadEnv } from "vite";
import { studioReviewEnabled } from "./scripts/studio-review-mode";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { isLocalStudioPlanRequest } from "./server/localStudioPlanMiddleware";

export default defineConfig(({ command, mode }) => {
  const review = command === "build" && studioReviewEnabled({
    ...loadEnv(mode, process.cwd(), "VITE_"), VERCEL_ENV: process.env.VERCEL_ENV,
  });
  // Each config instance owns only its runtime; old close hooks must not close
  // the replacement created during a restart.
  let closePilot: (()=>Promise<void>) | undefined;
  let pilotClosing: Promise<void> | undefined;
  const closeLocalPilot = () => pilotClosing ??= Promise.resolve().then(() => closePilot?.());
  return ({
  define: { "import.meta.env.STUDIO_SAMPLE_BUILD": JSON.stringify(review) },
  // worktrees/ holds other full checkouts (thousands of folders). Watching them cost over a
  // minute on every cold start and never affects this app.
  server: {watch: {ignored: ["**/.superpowers/**", "**/worktrees/**"]}},
  // Scan only the app's entries for dependency pre-bundling. Vite's default scans every
  // .html file in the repo, including e2e/fixtures/*.html, whose `@/` imports don't
  // resolve there; that failed scan made Vite skip pre-bundling, so a cold first page
  // fetched hundreds of unbundled library files one by one.
  optimizeDeps: { entries: ["index.html", "src/studio-preview.tsx"] },
  resolve: {
    alias: {
      "@/components/studio/GrowthImageWorkspaceDev": fileURLToPath(
        new URL(
          command === "serve"
            ? "./src/components/studio/GrowthImageWorkspaceDev.tsx"
            : "./src/components/studio/GrowthImageWorkspaceProduction.tsx",
          import.meta.url,
        ),
      ),
    },
  },
  build: {
    manifest: true,
    rollupOptions: { output: { manualChunks(moduleId) {
      const id = moduleId.replaceAll("\\", "/");
      if (!id.includes("/node_modules/")) return;
      // D17 module analysis identified these shared dependencies in the entry chunk.
      if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "vendor-react";
      if (id.includes("/node_modules/@supabase/")) return "vendor-supabase";
      if (id.includes("/node_modules/@tanstack/")) return "vendor-router";
    } } },
  },
  plugins: [
    ...(review ? [{
      name: "studio-review-entry",
      transformIndexHtml: {
        order: "pre" as const,
        handler: (html: string) => html.replace("/src/main.tsx", "/src/studio-review/entry.tsx"),
      },
    }] : []),
    {
      name: "local-hono-api",
      apply: "serve",
      transformIndexHtml(html) {
        return process.env.VITE_STUDIO_FIXTURE === "true"
          ? html.replace('/src/main.tsx', '/src/studio-preview.tsx') : html;
      },
      async closeBundle() {await closeLocalPilot();},
      async configureServer(server) {
        if (process.env.VITE_STUDIO_FIXTURE === "true") {
          const [{createControlledPilotMockApp},{createViteApiMiddleware}]=await Promise.all([
            import("./server/lib/creatorGrowth/pilot/mockApp.js"),import("./server/devApi.js"),
          ]);
          const {openDurablePilot}=await import("./server/lib/creatorGrowth/pilot/durableRuntime.js");
          const runtime=await openDurablePilot(process.env.KOCMAX_LOCAL_PILOT_DIRECTORY ?? ".superpowers/controlled-pilot-local-v2-db");
          closePilot=runtime.close;
          // Vite configures the replacement before invoking old closeBundle.
          // Release this owner first; a failed close must abort the restart.
          const restart=server.restart.bind(server);
          server.restart=async(forceOptimize)=>{await closeLocalPilot();await restart(forceOptimize);};
          const fixtureMiddleware=createViteApiMiddleware(createControlledPilotMockApp(runtime.pilot,runtime.journey,runtime.privateWorkspace));
          server.middlewares.use((req,res,next)=>{
            if(!req.url?.startsWith("/api/controlled-pilot-mock/"))return next();
            if(pilotClosing){res.statusCode=503;res.end('LOCAL_PILOT_RESTARTING');return;}
            return fixtureMiddleware(req,res,next);
          });
          // Local DEV fixture only. The production API entrypoint never mounts this harness.
          if (!process.env.PROPOSAL_SIGNING_KEY) {
            process.env.PROPOSAL_SIGNING_KEY = randomBytes(32).toString("base64");
          }
          // Explicit local DEV fixture process only; production API never runs this hook.
          process.env.STUDIO_THREADS = "true";
          process.env.STUDIO_MCP_ENABLED = "false";
          const {createLocalStudioPlanApp}=await import("./server/localStudioPlanApp.js");
          const localPlanMiddleware=createViteApiMiddleware(createLocalStudioPlanApp());
          server.middlewares.use((req,res,next)=>{
            const url=req.url??"";
            if(!isLocalStudioPlanRequest(url))return next();
            return localPlanMiddleware(req,res,next);
          });
          return;
        }
        const [{ createApp }, { createViteApiMiddleware }] = await Promise.all([
          import("./server/app.js"),
          import("./server/devApi.js"),
        ]);
        server.middlewares.use(createViteApiMiddleware(createApp().app));
      },
    },
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    // Read only this app's tsconfig. By default the plugin searches the whole folder for
    // tsconfig files, including every checkout under worktrees/, which slowed every cold start.
    tsconfigPaths({ projects: ["./tsconfig.json"] }),
  ],
});
});
