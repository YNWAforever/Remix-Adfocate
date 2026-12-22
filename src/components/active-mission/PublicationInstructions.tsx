import { useId } from "react";
import { publicationEvidenceRequired, type MissionPublicationView, type MissionPublicationInstructionsView } from "@/lib/activeMission";
import { formatHongKongDateTime } from "@/lib/creatorFormatting";
import { useI18n } from "@/lib/i18n";
import { platformLabelKey } from "@/lib/missionMeta";

type Props = {
  publication: MissionPublicationView;
  preview?: false;
} | {
  publication: { platform: string; instructions: Pick<MissionPublicationInstructionsView, "publicationInstructions" | "requiredDisclosures" | "expectedAccount" | "proofEvidencePolicy"> };
  preview: true;
  publicationWindowHours: number;
};

export function PublicationInstructions(props: Props) {
  const { publication } = props;
  const { t, lang } = useI18n();
  const copy = (previewKey: string, liveKey: string) => t(props.preview ? previewKey : `app.activeMission.publication.instructions.${liveKey}`);
  // Production ids are UUIDs; only an explicit "version-N" id carries a version number.
  const versionNumber = props.preview ? undefined : /^version-(\d+)$/.exec(props.publication.approvedVersionId ?? "")?.[1];
  const headingId = useId();
  const { instructions } = publication;
  const preview = Boolean(props.preview);
  return (
    <section
      aria-labelledby={headingId}
      className={preview
        ? "rounded-[var(--radius)] border-2 border-[var(--color-ink)] bg-white p-5 shadow-[var(--shadow-sm)]"
        : "s-card s-stack"}
    >
      <div className={preview ? "flex flex-wrap items-start justify-between gap-3" : "s-between"}>
        <div className={preview ? "" : "s-stack"} style={preview ? undefined : { gap: 6 }}>
          <p className={preview ? "font-heading text-xs font-bold uppercase tracking-[0.16em] text-[var(--color-soft-ink)]" : "s-eyebrow"}>
            {copy("app.admin.missionEditor.previewGuidance", "guidance")}
          </p>
          <h2 id={headingId} className={preview ? "mt-1 font-heading text-xl font-bold" : ""}>
            {t("app.admin.missionEditor.publicationInstructions")}
          </h2>
        </div>
        {props.preview ? null : <span className="s-tag mint">{versionNumber ? t("app.activeMission.publication.instructions.approvedVersionNumber", { number: versionNumber }) : t("app.activeMission.publication.instructions.approvedVersion")}</span>}
      </div>

      <dl className={preview ? "mt-5 grid gap-4 sm:grid-cols-2" : "s-row"} style={preview ? undefined : { gap: "12px 32px", alignItems: "flex-start", margin: 0 }}>
        <div>
          <dt className={preview ? "text-xs font-bold uppercase tracking-wide text-[var(--color-soft-ink)]" : "s-eyebrow"} style={preview ? undefined : { fontSize: 11 }}>
            {t("app.mission.cardPlatform")}
          </dt>
          <dd className={preview ? "mt-1 font-semibold" : ""} style={preview ? undefined : { margin: 0, fontWeight: 600 }}>
            {publication.platform ? t(platformLabelKey(publication.platform)) : t("app.mission.notProvided")}
          </dd>
        </div>
        <div>
          <dt className={preview ? "text-xs font-bold uppercase tracking-wide text-[var(--color-soft-ink)]" : "s-eyebrow"} style={preview ? undefined : { fontSize: 11 }}>
            {copy("app.admin.missionEditor.expectedAccount", "account")}
          </dt>
          <dd className={preview ? "mt-1 font-semibold" : ""} style={preview ? undefined : { margin: 0, fontWeight: 600 }}>
            {instructions.expectedAccount ?? copy("app.mission.notProvided", "accountFallback")}
          </dd>
        </div>
        <div className={preview ? "sm:col-span-2" : ""}>
          <dt className={preview ? "text-xs font-bold uppercase tracking-wide text-[var(--color-soft-ink)]" : "s-eyebrow"} style={preview ? undefined : { fontSize: 11 }}>
            {copy("app.admin.missionEditor.previewDeadline", "deadline")}
          </dt>
          <dd className={preview ? "mt-1" : ""} style={preview ? undefined : { margin: 0 }}>
            {props.preview ? Number.isInteger(props.publicationWindowHours) && props.publicationWindowHours > 0
              ? t("app.admin.missionEditor.afterApprovalHours", { hours: props.publicationWindowHours }) : t("app.mission.notProvided")
              : <time dateTime={props.publication.instructions.publishDueAt}>{formatHongKongDateTime(props.publication.instructions.publishDueAt, lang === "zh" ? "zh-HK" : "en-US")}</time>}
          </dd>
        </div>
      </dl>

      <div className={preview ? "mt-5 rounded-2xl bg-[var(--color-paper)] p-4" : "s-note"} style={preview ? undefined : { alignItems: "flex-start" }}>
        <p className={preview ? "whitespace-pre-wrap text-sm leading-6" : "whitespace-pre-wrap"}>{instructions.publicationInstructions}</p>
      </div>

      {instructions.requiredDisclosures.length > 0 ? (
        <div className={preview ? "mt-5" : "s-stack"} style={preview ? undefined : { gap: 8 }}>
          <h3 className={preview ? "font-heading text-sm font-bold" : ""}>{copy("app.admin.missionEditor.requiredDisclosures", "disclosures")}</h3>
          <ul className={preview ? "mt-2 list-disc space-y-1 pl-5 text-sm" : "s-list-check"}>
            {instructions.requiredDisclosures.map((disclosure) => <li key={disclosure}>{disclosure}</li>)}
          </ul>
        </div>
      ) : null}

      <p className={preview ? "mt-5 rounded-xl border border-[var(--color-ink)] px-3 py-2 text-sm font-semibold" : "s-tag ghost"}>
        {publicationEvidenceRequired(instructions.proofEvidencePolicy) ? copy("app.admin.missionEditor.evidenceRequired", "evidenceRequired") : copy("app.admin.missionEditor.evidenceOptional", "evidenceOptional")}
      </p>
    </section>
  );
}
