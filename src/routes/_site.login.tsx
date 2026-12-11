import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { ArrowRight, Building2, Sparkles } from "lucide-react";
import { useStudioText } from "@/components/studio/StudioPrimitives";
import { useSignedIn } from "@/components/studio/StudioPublic";
import { safeCreatorReturn } from "@/lib/authFeedback";

type LoginSearch = { next?: string; ref?: string; mode?: "signup" };

/**
 * adfocate.com/login: one door for both studios. A `next` link that already
 * names a studio page skips the choice and goes straight to that studio's sign-in.
 * Referral (`ref`) and sign-up (`mode=signup`) links are creator links: they go
 * straight to the creator sign-in and keep those parameters, because sign-up
 * reads `ref` from the URL to credit the referral.
 */
export const Route = createFileRoute("/_site/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    ...(typeof search.next === "string" ? { next: search.next } : {}),
    ...(typeof search.ref === "string" && search.ref ? { ref: search.ref } : {}),
    ...(search.mode === "signup" ? { mode: "signup" as const } : {}),
  }),
  beforeLoad: ({ search }) => {
    const creatorNext = safeCreatorReturn(search.next);
    if (creatorNext || search.ref || search.mode) {
      throw redirect({ to: "/creator/login", search: creatorSearch({ ...search, next: creatorNext ?? undefined }) });
    }
    if (search.next && /^\/brand(\/|$)/.test(search.next)) throw redirect({ to: "/brand/login" });
  },
  component: StudioChooser,
});

function creatorSearch({ next, ref, mode }: LoginSearch): LoginSearch {
  return { ...(next ? { next } : {}), ...(ref ? { ref } : {}), ...(mode ? { mode } : {}) };
}

function StudioChooser() {
  const tx = useStudioText();
  const search = Route.useSearch();
  // Already signed in: open the studio directly (each studio still checks access).
  const signedIn = useSignedIn();
  return (
    <div className="s-public-main s-stack">
      <section className="s-stack">
        <span className="s-tag mint">{tx("登入", "Sign in")}</span>
        <h1>{tx("選擇你的工作室", "Choose your studio")}</h1>
        <p>{tx("創作者及品牌各有專屬工作室。請選擇你要登入的一邊。", "Creators and brands each have their own studio. Pick the one you work in.")}</p>
      </section>
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
        <Link to={signedIn ? "/creator" : "/creator/login"} search={signedIn ? undefined : creatorSearch({ ...search, next: safeCreatorReturn(search.next) ?? undefined })} className="s-card mint s-stack" aria-label={signedIn ? tx("進入創作者工作室", "Open the creator studio") : tx("創作者工作室登入", "Sign in to the creator studio")}>
          <Sparkles size={22} aria-hidden />
          <h2>{tx("創作者工作室", "Creator studio")}</h2>
          <p>{tx("接任務、提交作品、追蹤獎賞及經驗值。", "Find missions, submit your work, and track rewards and XP.")}</p>
          <span className="s-icon-title">{signedIn ? tx("進入創作者工作室", "Open creator studio") : tx("創作者登入", "Creator sign in")} <ArrowRight size={16} aria-hidden /></span>
        </Link>
        <Link to={signedIn ? "/brand" : "/brand/login"} className="s-card lilac s-stack" aria-label={signedIn ? tx("進入品牌工作室", "Open the brand studio") : tx("品牌工作室登入", "Sign in to the brand studio")}>
          <Building2 size={22} aria-hidden />
          <h2>{tx("品牌工作室", "Brand studio")}</h2>
          <p>{tx("建立任務、審批創作者作品、查看成效。", "Create missions, review creator work, and see results.")}</p>
          <span className="s-icon-title">{signedIn ? tx("進入品牌工作室", "Open brand studio") : tx("品牌登入", "Brand sign in")} <ArrowRight size={16} aria-hidden /></span>
        </Link>
      </div>
      <p>
        {tx("還未有帳戶？創作者可在登入頁建立帳戶；品牌請", "No account yet? Creators can sign up from the sign-in page. Brands, please ")}
        <Link to="/contact">{tx("聯絡我們", "contact us")}</Link>
        {tx("。", ".")}
      </p>
    </div>
  );
}
