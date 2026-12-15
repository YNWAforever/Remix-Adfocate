import { CheckCircle2, ListChecks } from "lucide-react";
import type { BriefCoachIssue } from "@/lib/studio/briefCoach";
import { useStudioText } from "./StudioPrimitives";
import "./brief-coach.css";

export function BriefCoach({ issues, dirty, onReview }: {
  issues: BriefCoachIssue[];
  dirty: boolean;
  onReview: (sectionId: string) => void;
}) {
  const tx = useStudioText();
  const ready = !issues.length;
  const numbers = (issue: BriefCoachIssue) => issue.sectionNumbers.join(tx("、", ", "));
  function message(issue: BriefCoachIssue) {
    const list = numbers(issue);
    const first = issue.sectionNumbers[0];
    if (issue.kind === "empty") {
      return issue.sectionNumbers.length === 1
        ? tx(`段落 ${first} 尚未填寫。`, `Section ${first} is still empty.`)
        : tx(`段落 ${list} 尚未填寫。`, `Sections ${list} are still empty.`);
    }
    if (issue.kind === "source-unavailable") {
      return issue.sectionNumbers.length === 1
        ? tx(`段落 ${first} 的來源已撤銷或不可用。`, `Section ${first} uses a revoked or unavailable source.`)
        : tx(`段落 ${list} 的來源已撤銷或不可用。`, `Sections ${list} use a revoked or unavailable source.`);
    }
    return issue.sectionNumbers.length === 1
      ? tx(`段落 ${first} 使用只限私人使用的來源，不能轉存到任務。`, `Section ${first} uses a private-only source and cannot transfer to a mission.`)
      : tx(`段落 ${list} 使用只限私人使用的來源，不能轉存到任務。`, `Sections ${list} use private-only sources and cannot transfer to a mission.`);
  }

  return <section className={`cs-brief-coach${ready ? " is-ready" : ""}`} aria-labelledby="brief-coach-title">
    <div className="cs-brief-coach-head">
      <div className="cs-brief-coach-title">
        <span className="cs-brief-coach-icon">
          {ready ? <CheckCircle2 aria-hidden="true"/> : <ListChecks aria-hidden="true"/>}
        </span>
        <h3 id="brief-coach-title">{tx("簡報檢查", "Brief check")}</h3>
      </div>
      {!ready && <span className="cs-brief-coach-count">{tx(`${issues.length} 項要檢視`, `${issues.length} to review`)}</span>}
    </div>
    {ready
      ? <p role="status">{dirty
          ? tx("所有段落已有內容，可以保存私人簡報。", "All sections have content. Ready to save as a private brief.")
          : tx("所有段落已有內容。", "All sections have content.")}</p>
      : <ul>
          {issues.map(issue => {
            const first = issue.sectionNumbers[0];
            return <li key={issue.kind}>
              <span>{message(issue)}</span>
              <button type="button" className="cs-brief-coach-review"
                aria-label={tx(`檢視段落 ${first}`, `Review Section ${first}`)}
                onClick={() => onReview(issue.sectionIds[0])}>{tx("檢視", "Review")}</button>
            </li>;
          })}
        </ul>}
  </section>;
}
