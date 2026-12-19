import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { GENERIC_ERROR, logServerError } from "./lib/httpErrors.js";
import { deploymentHealthMetadata } from "./lib/releaseHealth.js";
import { workspaceAuth } from "./middleware/workspace.js";
import { workspaceRoutes } from "./routes/workspace.js";
import { meBootstrap, meRoutes } from "./routes/me.js";
import { onboardingRoutes } from "./routes/onboarding.js";
import { walletRoutes } from "./routes/wallet.js";
import { missionRoutes } from "./routes/missions.js";
import { redemptionRoutes } from "./routes/redemption.js";
import { adminRoutes } from "./routes/admin.js";
import { matchRoutes } from "./routes/match.js";
import { notificationRoutes } from "./routes/notifications.js";
import { copilotRoutes } from "./routes/copilot.js";
import { assistantRoutes } from "./routes/assistant.js";
import { publicRoutes } from "./routes/public.js";
import { socialRoutes } from "./routes/social.js";
import { cronRoutes } from "./routes/cron.js";
import { profileMediaRoutes } from "./routes/profileMedia.js";
import { consentRoutes } from "./routes/consents.js";
import { accountRoutes } from "./routes/account.js";
import { contentRoutes } from "./routes/content.js";
import { academyRoutes } from "./routes/academy.js";
import { academyLessonsRoutes } from "./routes/academyLessons.js";
import { brandRoutes } from "./routes/brand.js";
import { campaignRoutes } from "./routes/campaigns.js";
import { activeMissionRoutes } from "./routes/activeMissions.js";
import { studioRoutes } from "./routes/studio.js";
import { createStudioCampaignPilotRoutes } from "./routes/studioCampaignPilot.js";
import type { CampaignPilotRuntime } from "./lib/studio/campaignPilot.js";
import { createStudioCampaignPlanPreviewRoutes } from "./routes/studioCampaignPlanPreview.js";
import type { CampaignPlanPreviewRuntime } from "./lib/studio/campaignPlanPreview.js";
import { createCreatorGrowthRoutes } from "./routes/creatorGrowth.js";
import { createCreatorGrowthPublishRoutes } from "./routes/creatorGrowthPublish.js";
import { createCreatorPilotRoutes, type CreatorPilotRouteDependencies } from "./routes/creatorPilot.js";
import { integrationRoutes } from "./routes/integrations.js";
import { integrationOAuthCallbacks, integrationOAuthRoutes } from "./routes/integrationOAuth.js";
import { integrationNoticeRoutes } from "./routes/integrationNotices.js";
import { getIntegrationService } from "./lib/integrations/runtime.js";
import { integrationMode } from "./lib/integrations/policy.js";
import type { LiveIntegrationRuntime } from "./lib/integrations/liveRuntime.js";
import { mcpSkillRoutes } from "./routes/mcp.js";
import { mcpPilotRoutes } from "./routes/mcpPilot.js";
import { mcpOAuthCallbackRoutes, mcpOAuthRoutes } from "./routes/mcpOAuth.js";
import { studioProposalRoutes } from "./routes/studioProposals.js";
import type { SkillPlannerPreviewRuntime } from "./lib/assistant/skillPlannerPreview.js";

export type Env = {
  Variables: { userId: string; workspaceId: string; jwt: string };
};

export function createApp(options: {
  creatorPilot?: CreatorPilotRouteDependencies;
  liveIntegrations?: LiveIntegrationRuntime | null;
  /** Explicit host injection only. No entrypoint composes or enables this by default. */
  skillPlannerPreview?: SkillPlannerPreviewRuntime | null;
  /** Explicit local rehearsal only. Production entrypoints pass nothing and the route stays closed. */
  campaignPilot?: CampaignPilotRuntime | null;
  /** Explicit host injection only. Production entrypoints pass nothing and the preview stays closed. */
  campaignPlanPreview?: CampaignPlanPreviewRuntime | null;
} = {}) {
  const app = new Hono<Env>().basePath("/api");
  const releaseIdentity = deploymentHealthMetadata();
  // Opt-in live package only. Absent or incomplete, every integration surface stays closed.
  // The production entry passes a runtime only when the deployment supplies the complete live package.
  const live = options.liveIntegrations ?? null;
  const liveMode = live?.mode;
  const liveOrigin = live?.origin;
  app.get("/health", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ ok: true, ...releaseIdentity });
  });
  // Last resort for unhandled exceptions: structured log, generic JSON body. A malformed JSON
  // request body (c.req.json() SyntaxError) is the client's fault, so it answers 400.
  app.onError((err, c) => {
    if (err instanceof SyntaxError) return c.json({ error: "Malformed JSON body", code: "bad_json" }, 400);
    if (err instanceof HTTPException) return err.getResponse();
    logServerError(c, "internal_error", err instanceof Error ? err.message : String(err));
    return c.json({ error: GENERIC_ERROR, code: "internal_error" }, 500);
  });

  // Unguarded: first-login creator bootstrap (runs before a creator row exists).
  app.route("/me", meBootstrap);

  // Unguarded operator endpoints (own shared-secret middleware, not workspaceAuth).
  app.route("/admin", adminRoutes);
  app.route("/brand", brandRoutes);
  app.route("/public", publicRoutes);
  app.route("/cron", cronRoutes);
  // Real provider redirect reachable only when the deployment supplies a complete live package.
  app.route("/integration-oauth", integrationOAuthCallbacks({ approvedOrigin: liveOrigin, getCoordinator: () => live?.coordinator ?? null }));
  // Read-only MCP pilot server reached by the studio chat over MCP (token + workspace scoped).
  app.route("/mcp-pilot", mcpPilotRoutes());
  // Provider OAuth callback (browser redirect); state row identifies the creator.
  app.route("/mcp-oauth", mcpOAuthCallbackRoutes());
  // No fixture dependencies or live receipt reader are installed in the original application.
  app.route("/integration-notices", integrationNoticeRoutes());

  const guarded = new Hono<Env>();
  guarded.use("*", workspaceAuth);
  guarded.route("/me", meRoutes);
  guarded.route("/me/profile-media", profileMediaRoutes);
  guarded.route("/me/consents", consentRoutes);
  guarded.route("/me/integrations", integrationRoutes({ getService: () => live?.service ?? getIntegrationService(), mode: () => liveMode ?? integrationMode(process.env) }));
  guarded.route("/me/integration-oauth", integrationOAuthRoutes({ approvedOrigin: liveOrigin, getCoordinator: () => live?.coordinator ?? null, currentConnection: live?.currentConnection, picker: live?.picker }));
  guarded.route("/me", accountRoutes);
  guarded.route("/onboarding", onboardingRoutes);
  guarded.route("/wallet", walletRoutes);
  guarded.route("/missions", missionRoutes);
  guarded.route("/my-missions", activeMissionRoutes);
  guarded.route("/campaigns", campaignRoutes);
  guarded.route("/match", matchRoutes);
  guarded.route("/notifications", notificationRoutes);
  guarded.route("/copilot", copilotRoutes);
  const assistantClients = {
    ...(options.skillPlannerPreview ? { skillPlannerPreview: options.skillPlannerPreview } : {}),
    ...(options.campaignPilot?.enabled ? { campaignPilot: options.campaignPilot } : {}),
  };
  guarded.route("/assistant", assistantRoutes(undefined, undefined, Object.keys(assistantClients).length ? assistantClients : undefined));
  guarded.route("/studio", studioRoutes);
  guarded.route("/studio", createStudioCampaignPilotRoutes(options.campaignPilot));
  guarded.route("/studio", createStudioCampaignPlanPreviewRoutes(options.campaignPlanPreview ?? null));
  guarded.route("/studio", studioProposalRoutes());
  guarded.route("/mcp", mcpSkillRoutes());
  guarded.route("/mcp", mcpOAuthRoutes());
  // Publication is separately guarded and disabled; no service/worker is installed.
  guarded.route("/creator-growth/publish", createCreatorGrowthPublishRoutes());
  // Explicit trusted server injection only; existing entrypoints pass no dependencies.
  guarded.route("/creator-growth/pilot", createCreatorPilotRoutes(options.creatorPilot));
  guarded.route("/creator-growth", createCreatorGrowthRoutes());
  guarded.route("/redemption", redemptionRoutes);
  guarded.route("/social", socialRoutes);
  guarded.route("/workspace", workspaceRoutes);
  guarded.route("/content", contentRoutes);
  guarded.route("/academy", academyRoutes);
  guarded.route("/academy", academyLessonsRoutes);
  app.route("/", guarded);

  return { app, guarded };
}
