import type { IntegrationSourceMetadata } from "../integrations/types";
import type { StudioPlanReceipt } from "./skillPlan";
export type StudioTopic = "missions" | "creation" | "performance" | "rewards";
export type StudioSection = { id: string; text: string; sourceIds: string[] };
export type StudioSource = { id: string; thread_id: string; title: string; content: string; url: string | null; kind: "manual" | "public" | "private"; shareable: boolean; question: string; platform: string; region: string | null; language: string | null; observed_at: string; revoked_at: string | null; status: "unverified"; integration?: IntegrationSourceMetadata | null };
export type StudioThread = { id: string; brand_id?: string | null; title: string; initial_prompt?: string | null; topic: StudioTopic; mission_id: string | null; conversation_id: string; revision: number; created_at: string };
export type StudioBrief = { id: string; thread_id: string; version: number; sections: StudioSection[]; created_at: string };
export type StudioLibraryEntry = { id: string; title: string; version: number; savedAt: string };
export type StudioLibraryPage = { entries: StudioLibraryEntry[]; nextPage: number | null };
export type StudioShare = { id: string; brief_id: string; submission_id: string; work_item_id: string; section_ids: string[]; draft_revision: number; created_at: string };
export type StudioToolDetail = { tool: string; server: string | null; outcome: string | null; duration_ms: number | null };
// Local preview only. An explicit null preserves a creator's decision to unlink a turn.
export type ReviewStepLink = { planId: string; campaignVersion: string; stepId: string; stepText: string };
export type StudioMessage = { reviewStep?: ReviewStepLink | null; id: string; role: "user" | "assistant"; content: string; created_at: string; tools?: string[]; tool_details?: StudioToolDetail[]; plan?: StudioPlanReceipt };
export type StudioDetail = { thread: StudioThread; sources: StudioSource[]; briefs: StudioBrief[]; shares: StudioShare[]; messages: StudioMessage[] };
export type PublicMission = { slug: string; title: string; points: number; level: string; deadline: string | null };
