import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { Hono } from "hono";
import { createClient } from "@supabase/supabase-js";
import { createOfflineStack, type OfflineStack } from "./offline-stack";
import { installProviderNetworkGuard } from "../release/delta-provider-network";
import { defaultBrand, recordSuggestionReview, type StudioBrand } from "../../src/lib/studio/brand";
import type { StudioThread, StudioDetail, StudioLibraryPage } from "../../src/lib/studio/types";
import type { Env } from "../../server/app";
import type { AssistantProvider } from "../../server/lib/assistant/chat";

const rootDir = "supabase/proposals/studio-brand-profiles";
const file = "20261213001000_studio_brand_profiles.sql";
const digest = (sql: string) => createHash("sha256").update(sql).digest("hex");

function ensure(ok: unknown, code: string): asserts ok {
  if (!ok) throw Object.assign(new Error(code), { code });
}

function log(facts: Record<string, unknown>) {
  process.stdout.write(JSON.stringify(facts) + "\n");
}

// Only the isolated, current-run stack below is accepted. No remote connection
// string or caller-provided SQL is read. Only non-sensitive facts leave the process.
export async function rehearse(root: string) {
  const sql = (await readFile(join(root, rootDir, file), "utf8")).replace(/\r\n?/g, "\n");
  const proposal = JSON.parse(await readFile(join(root, rootDir, "manifest.json"), "utf8"));
  ensure(
    proposal.status === "proposed" &&
      proposal.path === rootDir + "/" + file &&
      digest(sql) === proposal.sha256 &&
      sql.startsWith("begin;") &&
      sql.trimEnd().endsWith("commit;"),
    "proposal-pin",
  );
  const checks = await readFile(join(root, "scripts/studio-memory/prerequisites.sql"), "utf8");
  const catalog = await readFile(join(root, "scripts/studio-memory/catalog.sql"), "utf8");
  ensure(Array.isArray(proposal.capabilities) && new Set(proposal.capabilities).size === 30, "proposal-contract");
  log({ stage: "starting-offline", proposalSha256: proposal.sha256 });
  const stack = await createOfflineStack(root);
  try {
    const origin = stack.apiOrigin;
    const guard = installProviderNetworkGuard([origin]);
    const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
    Object.assign(console, { log: () => {}, warn: () => {}, error: () => {}, info: () => {} });
    try {
      Object.assign(process.env, {
        SUPABASE_URL: origin,
        SUPABASE_ANON_KEY: stack.anonKey,
        SUPABASE_SERVICE_KEY: stack.serviceKey,
        STUDIO_THREADS: "true",
      });
      await checkFlow(stack, sql, catalog, proposal.capabilities, checks);
      ensure(guard.blockedRequests() === 0, "unexpected-request");
      log({ stage: "verified", outboundNonLocalRequests: guard.blockedRequests(), releaseApproved: false });
    } finally {
      guard.close();
      Object.assign(console, original);
    }
  } finally {
    await stack.close();
    log({ stage: "owned-stack-removed" });
  }
}

async function checkFlow(
  stack: OfflineStack,
  sql: string,
  catalog: string,
  expectedCapabilities: string[],
  checks: string,
) {
  const { workspaceAuth } = await import("../../server/middleware/workspace");
  const { studioRoutes } = await import("../../server/routes/studio");
  const { assistantRoutes } = await import("../../server/routes/assistant");
  const { accountRoutes } = await import("../../server/routes/account");
  const { runTool } = await import("../../server/lib/assistant/tools");
  let prompt = "";
  const model: AssistantProvider = {
    chat: async ({ messages }) => {
      prompt = JSON.stringify(messages);
      return { content: "Local response", toolCalls: [] };
    },
    embed: async () => {
      throw Error("no embedding provider");
    },
  };
  const app = new Hono<Env>()
    .use("*", workspaceAuth)
    .route("/studio", studioRoutes)
    .route("/assistant", assistantRoutes(model))
    .route("/me", accountRoutes);
  const sdk = (key: string) =>
    createClient(stack.apiOrigin, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: randomUUID(),
      },
    });
  const admin = sdk(stack.serviceKey);
  // PostgREST refreshes its schema asynchronously after NOTIFY.
  for (let i = 0; i < 30; i++) {
    const { error } = await admin.from("studio_threads").select("id").limit(1);
    if (!error) break;
    ensure(error.code === "PGRST205" && i < 29, "baseline-schema");
    await wait(300);
  }
  const slug = "studio-" + stack.runId;
  const scope = { id: randomUUID(), slug, name: "Local Studio test" };
  const other = { id: randomUUID(), slug: slug + "-separate", name: "Separate test workspace" };
  ensure(!(await admin.from("workspaces").insert([scope, other])).error, "workspaces");
  async function actor(workspace: typeof scope) {
    const email = "studio-" + randomUUID() + "@example.test";
    const password = "Aa1!" + randomBytes(30).toString("hex");
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    ensure(!created.error && created.data.user, "actor");
    const id = created.data.user.id;
    ensure(
      !(
        await admin
          .from("creators")
          .insert({ id, workspace_id: workspace.id, display_name: "Test", onboarding_completed: true })
      ).error,
      "membership",
    );
    const client = sdk(stack.anonKey);
    const signed = await client.auth.signInWithPassword({ email, password });
    ensure(!signed.error && signed.data.user.id === id && signed.data.session, "session");
    let token = signed.data.session.access_token;
    async function signInAgain() {
      const session = await sdk(stack.anonKey).auth.signInWithPassword({ email, password });
      ensure(!session.error && session.data.user.id === id && session.data.session, "sign-in-again");
      ensure(session.data.session.access_token !== token, "fresh-session");
      token = session.data.session.access_token;
    }
    async function call<T>(path: string, method = "GET", body?: unknown, expected: number | number[] = 200) {
      const response = await app.request(path, {
        method,
        headers: {
          Authorization: "Bearer " + token,
          "X-Workspace-Slug": workspace.slug,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = (await response.json()) as T & { code?: string };
      const category = path.split("/").slice(1, 3).join("-").split("?")[0];
      const reason = typeof data?.code === "string" && /^[a-z0-9_]+$/i.test(data.code) ? data.code : "unexpected";
      ensure([expected].flat().includes(response.status), category + "-" + response.status + "-" + reason);
      return data;
    }
    return { id, client, call, signInAgain };
  }
  const owner = await actor(scope),
    peer = await actor(scope),
    outsider = await actor(other);
  const create = (title: string, brandId?: string) => ({
    action: "create_thread",
    requestId: randomUUID(),
    payload: { title, topic: "creation", initialPrompt: "Draft for " + title, ...(brandId ? { brandId } : {}) },
  });
  const start = async (payload: ReturnType<typeof create>) =>
    (await owner.call<{ result: StudioThread }>("/studio/commands", "POST", payload)).result;
  const save = (brand: StudioBrand, status = 200) => owner.call<StudioBrand>("/studio/brands", "PUT", brand, status);
  const ask = async (thread: StudioThread) => {
    prompt = "";
    const answer = await owner.call<{ persistence: string }>("/assistant/chat", "POST", {
      conversation_id: thread.conversation_id,
      client_request_id: randomUUID(),
      message: "Suggest an opening",
      locale: "en",
    });
    ensure(answer.persistence === "saved" && prompt.length > 0, "turn-persistence");
    return prompt;
  };
  const has = (input: unknown, key: string) => JSON.stringify(input).includes(key);

  // Validate dependencies and name collisions without requiring a hosted migration ledger.
  async function preflight() {
    const rows = await stack.sql(
      "begin isolation level repeatable read read only; set local search_path=pg_catalog;\n" +
        checks +
        ";\nrollback;",
    );
    ensure(rows.length === 1, "preflight-output");
    const blockers: string[] = JSON.parse(rows[0]);
    ensure(Array.isArray(blockers), "preflight-format");
    return blockers;
  }
  const before = await preflight();
  if (before.length) log({ stage: "dependencies", blockers: before });
  ensure(!before.length, "studio-dependencies");

  const oldCommand = create("Personal topic");
  const old = await start(oldCommand);
  const available = await owner.call<{ available?: boolean }>("/studio/brands");
  ensure(available.available === false, "original-availability");
  ensure(has(await owner.call("/studio/threads"), old.id), "original-personal-list");
  ensure((await app.request("/studio/brands")).status === 401, "anonymous-denied");
  log({ stage: "before-upgrade", legacyChat: true, anonymousDenied: true });

  // A rehearsal of a transaction rollback and a separate committed local upgrade.
  await stack.sql(sql.trimEnd().slice(0, -"commit;".length) + "rollback;");
  const rollback = await stack.sql(
    "select to_regclass('public.studio_brand_profiles') is null and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='studio_threads' and column_name='brand_id');",
  );
  ensure(rollback[0] === "t" && (await start(oldCommand)).id === old.id, "rollback");
  ensure(!(await preflight()).length, "rollback-dependencies");
  await stack.sql(sql + "\nnotify pgrst, 'reload schema';");
  ensure((await preflight()).includes("brand-relations-present"), "duplicate-install-not-blocked");
  const capabilities = await stack.sql(catalog);
  ensure([...capabilities].sort().join("\n") === [...expectedCapabilities].sort().join("\n"), "catalog");
  for (let i = 0; i < 30; i++) {
    const list = await owner.call<{ available?: boolean; brands: StudioBrand[] }>("/studio/brands");
    if (list.available !== false && list.brands.length === 0) break;
    ensure(i < 29, "schema-reload");
    await wait(300);
  }
  ensure((await owner.call<StudioDetail>("/studio/threads/" + old.id)).thread.brand_id === null, "old-chat-kept");
  ensure((await start(oldCommand)).id === old.id, "legacy-receipt");
  log({ stage: "upgrade", rollback: true, legacyChatPreserved: true, capabilities: capabilities.length });

  const makeBrand = (id: string | null, name: string, memory: string) => ({
    id,
    revision: 0,
    profile: { ...defaultBrand.profile, name, voice: "Warm", memories: [memory] },
  });
  const personal = await save(makeBrand(null, "Personal brand", "personal-style"));
  const a = await save(makeBrand(randomUUID(), "Island Coffee", "coffee-style"));
  const b = await save(makeBrand(randomUUID(), "Tea House", "tea-style"));
  ensure(personal.id === null && a.id && b.id && a.revision === 1, "profile-creation");
  const intent = create("Coffee launch", a.id);
  const coffee = await start(intent);
  ensure(coffee.brand_id === a.id && (await start(intent)).id === coffee.id, "create-retry");
  await owner.call("/studio/commands", "POST", { ...intent, payload: { ...intent.payload, brandId: b.id } }, 409);
  await start(create("Second coffee", a.id));
  const tea = await start(create("Tea launch", b.id));
  const history = await owner.call<{ threads: StudioThread[] }>("/studio/threads?brand=" + a.id);
  ensure(history.threads.length === 2 && history.threads.every((x) => x.brand_id === a.id), "brand-history");
  const original = await owner.call<{ threads: StudioThread[] }>("/studio/threads");
  ensure(original.threads.length === 1 && original.threads[0].id === old.id, "personal-history");
  for (const actor of [peer, outsider]) {
    ensure(!has(await actor.call("/studio/brands"), a.id), "brand-list-private");
    await actor.call("/studio/threads/" + coffee.id, "GET", undefined, 404);
    await actor.call("/studio/commands", "POST", create("Denied", a.id), 404);
    await actor.call("/studio/brands", "PUT", a, 409);
  }
  for (const client of [sdk(stack.anonKey), owner.client, peer.client]) {
    const read = await client.from("studio_brand_profiles").select("id");
    ensure(read.error && ["42501", "PGRST205"].includes(read.error.code), "no-direct-profile-read");
    const direct = await client.rpc("save_studio_brand", {
      p_workspace: scope.id,
      p_creator: owner.id,
      p_brand: a.id,
      p_revision: a.revision,
      p_profile: a.profile,
    });
    ensure(direct.error && ["42501", "PGRST202"].includes(direct.error.code), "no-direct-profile-write");
    const createDirect = await client.rpc("create_studio_brand_thread", {
      p_workspace: scope.id,
      p_creator: owner.id,
      p_request: randomUUID(),
      p_payload: intent.payload,
    });
    ensure(createDirect.error && ["42501", "PGRST202"].includes(createDirect.error.code), "no-direct-thread-write");
  }
  log({
    stage: "isolation",
    ownerOnly: true,
    crossWorkspaceDenied: true,
    browserAccessDenied: true,
    requestReplaySafe: true,
  });

  for (const thread of [coffee, tea]) {
    await owner.call("/studio/commands", "POST", {
      action: "save_brief",
      requestId: randomUUID(),
      payload: {
        threadId: thread.id,
        revision: 0,
        sections: [{ id: randomUUID(), text: "Private copy", sourceIds: [] }],
      },
    });
  }
  const library = await owner.call<StudioLibraryPage>("/studio/library?brand=" + a.id);
  ensure(
    library.entries.length === 1 && library.entries[0].id === coffee.id && !has(library, "Private copy"),
    "library-filter",
  );
  for (const tool of ["get_my_recent_threads", "get_my_saved_briefs"]) {
    const result = await runTool(tool, "{}", owner.client, { workspaceId: scope.id, brandId: a.id });
    ensure(
      result.includes("Coffee launch") && !result.includes("Tea launch") && !result.includes("Private copy"),
      "tool-filter",
    );
  }
  log({ stage: "work", libraryScoped: true, assistantHistoryToolsScoped: true });

  const first = await ask(coffee);
  ensure(
    first.includes("coffee-style") && !first.includes("tea-style") && !first.includes("personal-style"),
    "first-turn",
  );
  const newVoice = "用簡短廣東話開場，唔好加標籤";
  const conversation = await owner.call<StudioDetail>("/studio/threads/" + coffee.id);
  const sourceMessage = conversation.messages.find((message) => message.role === "user");
  ensure(sourceMessage, "missing-origin");
  const reviewed = recordSuggestionReview({ ...a.profile, memories: [newVoice] }, sourceMessage.id);
  const edited = await save({ ...a, profile: reviewed });
  await owner.signInAgain();
  const reopened = await owner.call<{ brands: StudioBrand[] }>("/studio/brands");
  const restored = reopened.brands.find((x) => x.id === a.id);
  ensure(restored?.revision === edited.revision && restored.profile.memories[0] === newVoice, "profile-reopened");
  ensure(restored.profile.reviewedMessageIds?.includes(sourceMessage.id), "review-not-restored");
  await save({ ...a, profile: { ...a.profile, memories: ["stale"] } }, 409);
  const second = history.threads.find((t) => t.id !== coffee.id)!;
  const updated = await ask(second);
  ensure(updated.includes(newVoice) && !updated.includes("coffee-style"), "cross-thread-update");
  ensure(!updated.includes(sourceMessage.id) && !updated.includes("reviewedMessageIds"), "review-metadata-exposed");
  const paused = await save({ ...edited, profile: { ...edited.profile, memoryEnabled: false } });
  const muted = await ask(coffee);
  ensure(!muted.includes(newVoice) && muted.includes("Island Coffee"), "pause");
  await save({ ...paused, profile: { ...paused.profile, memoryEnabled: true, memories: [] } });
  const forgotten = await ask(second);
  ensure(!forgotten.includes(newVoice) && !forgotten.includes("coffee-style"), "remove");
  const otherBrand = await ask(tea);
  ensure(otherBrand.includes("tea-style") && !otherBrand.includes("Island Coffee"), "switch-brand");
  log({
    stage: "memory",
    model: "local stub",
    turns: 5,
    freshSession: true,
    edit: true,
    staleWriteDenied: true,
    paused: true,
    removed: true,
    brandSwitch: true,
  });

  // Two requests race to save one version, then race for the last free slot.
  // Use the same UUID in another workspace to exercise composite ownership.
  const separate = await outsider.call<StudioBrand>(
    "/studio/brands",
    "PUT",
    makeBrand(a.id, "Outside", "outside-style"),
  );
  async function race(left: StudioBrand, right: StudioBrand, conflict: string) {
    const results = await Promise.all(
      [left, right].map((brand) =>
        outsider.call<StudioBrand | { code: string }>("/studio/brands", "PUT", brand, [200, 409]),
      ),
    );
    ensure(
      results.filter((x) => "code" in x && x.code === conflict).length === 1 &&
        results.filter((x) => "revision" in x && x.revision === left.revision + 1).length === 1,
      "concurrent-" + conflict,
    );
  }
  const revise = (voice: string) => ({ ...separate, profile: { ...separate.profile, voice } });
  await race(revise("Concise"), revise("Cheerful"), "STALE_BRAND");
  const another = () => makeBrand(randomUUID(), "Other", "outside-style");
  for (let i = 0; i < 18; i++) await outsider.call("/studio/brands", "PUT", another());
  await race(another(), another(), "BRAND_LIMIT");
  await outsider.call("/studio/brands", "PUT", makeBrand(null, "Personal", "outside-personal"));
  const complete = await outsider.call<{ brands: StudioBrand[] }>("/studio/brands");
  ensure(
    complete.brands.length === 21 && complete.brands.filter((p) => p.id === null).length === 1,
    "personal-limit",
  );
  ensure(!has(await owner.call("/studio/brands"), "outside-style"), "same-id-isolation");
  log({ stage: "concurrency", oneRevisionWinner: true, namedLimit: 20, personalIndependent: true });
  const peerBrand = makeBrand(null, "Separate owner", "separate-style");
  await peer.call("/studio/brands", "PUT", peerBrand);
  const detail = await owner.call<StudioDetail>("/studio/threads/" + coffee.id);
  await owner.call("/studio/commands", "POST", {
    action: "add_source",
    requestId: randomUUID(),
    payload: {
      threadId: coffee.id,
      revision: detail.thread.revision,
      kind: "private",
      shareable: false,
      title: "Local note",
      content: "Test source",
      question: "What changed?",
      platform: "manual",
      language: "zh-Hant",
      region: "HK",
      observed_at: new Date().toISOString(),
    },
  });
  const recovery = await stack.recover(catalog, expectedCapabilities);
  log({ stage: "restored-offline-copy", ...recovery });
  const exported = await owner.call("/me/export");
  ensure(
    has(exported, "tea-style") &&
      !has(exported, "separate-style") &&
      !has(exported, newVoice) &&
      !has(exported, "outside-style"),
    "export-scope",
  );
  await owner.call("/me/delete", "POST", { confirm: "DELETE" });
  await owner.call("/studio/brands", "GET", undefined, 401);
  const remaining = await admin.from("studio_brand_profiles").select("creator_id").eq("workspace_id", scope.id);
  ensure(
    !remaining.error && remaining.data.length === 1 && remaining.data[0].creator_id === peer.id,
    "cleanup-scope",
  );
  ensure(has(await peer.call("/studio/brands"), "separate-style"), "peer-intact");
  ensure(has(await outsider.call("/studio/brands"), "outside-style"), "other-workspace-intact");
  const emptied = await admin.from("studio_threads").select("id").eq("creator_id", owner.id);
  ensure(!emptied.error && emptied.data.length === 0, "owner-threads-deleted");
  log({
    stage: "lifecycle",
    exportScoped: true,
    deletedSessionDenied: true,
    ownedProfilesErased: true,
    peerPreserved: true,
  });
}
