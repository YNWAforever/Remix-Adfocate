import { createContext, useContext, type RefObject } from "react";
import type { MyMission } from "@/lib/queries/kocmax";

export type StudioPanel = "missions" | "work" | "library" | "progress" | "menu" | "history" | "tools" | "images" | "notifications" | "profile";
export type StudioInsert = { text: string; missionId?: string; missionSlug?: string };
export type StudioComposer = {
  insert: (item: StudioInsert) => boolean;
  find?: () => void;
  open?: (tab: "chat" | "brief" | "skill") => void;
};

export const StudioActions = createContext<{
  composer: RefObject<StudioComposer | null>;
  show: (panel: StudioPanel) => void;
  resume?: MyMission;
} | null>(null);
export const useStudioActions = () => useContext(StudioActions);

export function extendDraft(draft: string, addition: string) {
  const value = draft.trim() ? draft.trimEnd() + "\n" + addition : addition;
  return value.length <= 4000 ? value : null;
}
