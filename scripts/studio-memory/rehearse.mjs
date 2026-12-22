// Dedicated Studio rehearsal process. No dotenv, deployment credentials or live provider access.
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const allowed = new Set([
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "TEMP",
  "TMP",
  "TMPDIR",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "LANG",
  "LC_ALL",
  "CI",
  "GITHUB_ACTIONS",
]);
for (const key of Object.keys(process.env)) if (!allowed.has(key.toUpperCase())) delete process.env[key];
if (process.argv.length !== 2) throw new Error("The local Studio rehearsal accepts no target or options");
let transformerServer;
try {
  const require = createRequire(import.meta.url),
    nested = createRequire(require.resolve("vite-node/package.json"));
  const viteRoot = dirname(nested.resolve("vite/package.json"));
  const [{ createServer }, { ViteNodeServer }, { ViteNodeRunner }] = await Promise.all([
    import(pathToFileURL(resolve(viteRoot, "dist/node/index.js")).href),
    import("vite-node/server"),
    import("vite-node/client"),
  ]);
  const root = fileURLToPath(new URL("../../", import.meta.url));
  transformerServer = await createServer({
    root,
    configFile: false,
    envFile: false,
    plugins: [],
    logLevel: "silent",
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  await transformerServer.pluginContainer.buildStart({});
  const transformer = new ViteNodeServer(transformerServer);
  const runner = new ViteNodeRunner({
    root,
    base: transformerServer.config.base,
    fetchModule: (id) => transformer.fetchModule(id),
    resolveId: (id, importer) => transformer.resolveId(id, importer),
  });
  await runner.executeId("/@vite/env");
  const rehearsal = await runner.executeFile(fileURLToPath(new URL("./rehearse.ts", import.meta.url)));
  await rehearsal.rehearse(root);
} catch (error) {
  const code =
    typeof error?.code === "string" && /^[a-z0-9_-]{1,90}$/i.test(error.code) ? error.code : "check-failed";
  process.stdout.write(JSON.stringify({ outcome: "failed", code, releaseApproved: false }) + "\n");
  process.exitCode = 1;
} finally {
  await transformerServer?.close();
}
