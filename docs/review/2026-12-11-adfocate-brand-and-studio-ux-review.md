# Adfocate brand redesign + KOCmax studio UX review — 2026-12-11

Branch `claude/adfocate-brand-redesign` (from `origin/main` f3d5c626). Tested locally: Vite dev server + local Supabase (seeded `demo` workspace), `VITE_STUDIO_SHELL / VITE_STUDIO_THREADS / VITE_PUBLIC_MISSION_PREVIEW = true` to match production, one test creator account. Desktop 1280 px and mobile 390 px.

## What changed (brand)

Source of truth: Adfocate Brand Guideline v1.5, One-Pager v1.5, Website Mockup deck.

- **Official logo** (`public/brand/adfocate-logo-color.png`, `-white.png`, `adfocate-mark-512.png`, favicon), extracted with transparency from the guideline. Never retyped.
- **Tokens**: Roboto + Noto Sans TC; Deep Black `#141414`, Body Ink `#343434`, Muted `#6B6B6A`, UI Magenta `#C4007A` for buttons/links, Brand Magenta `#EC008C` large display only, Lime `#8CC63F`, Soft Green `#EAF5DC`, Soft Pink `#FDE6F3`, Soft Gray `#F5F5F3`, Hairline `#E6E6E4`. Studio purple and Acid Y2K palettes remapped (`studio.css`, `publish.css`, `studio-journeys.css`, `styles.css`). Hard offset shadows, dot-grid texture removed.
- **New company home** (`/`, `AdfocateHome.tsx`) replacing www.adfocate.com (currently a suspended Bluehost page): Mode B hero (Deep Black, one magenta disc + lime ring), core services, 4-step process, human-in-the-loop line, trust & compliance table, KOCmax creator band, Mode B close with the locked Quarry Bay address. No client logos, no unsourced figures, no guaranteed reach/ROI.
- **Lockup**: inside the creator app the adFocate logo leads and KOCmax follows as a subordinate typographic lockup (KOC black, max magenta, lime rule). Applied to sidebar, top bar, login, brand login, onboarding. `ADFOCATE` all-caps stickers fixed to `Adfocate`.
- Public header/footer rebuilt: Brands · Creators · Contact · More, "Creator sign in" CTA.

## Test cases run

| # | Case | Result |
|---|------|--------|
| 1 | Sign up with email + password | Auth user created, but `/api/me/bootstrap` returned 500 in local dev (API server env not loaded); UI showed a generic error |
| 2 | Sign in → onboarding (terms → platforms → missions → welcome points) | Pass |
| 3 | Creator home `/home` | Renders; several issues below |
| 4 | Studio: start a discussion from `/studio` | Thread created; with server `STUDIO_THREADS` unset → 404s. With it set → thread + message saved, no AI reply locally (no AI key), unclear pending state |
| 5 | Join mission "咖啡店打卡" | Pass (quota 18 → 17) |
| 6 | Generate content ideas on a mission | Opens a second platform picker before generating |
| 7 | `/my` → open joined mission | Goes to the public mission page, not the submission workspace |

## Problems found and suggestions (most important first)

1. **Home greets the creator by raw email** ("creator.qa1@adfocate.test，今天想創作些甚麼？"), wrapping across three lines on mobile. → Use display name / IG handle collected in onboarding; fall back to "你好，今天想創作些甚麼？".
2. **Fresh account shows an error card** in "接著上次的靈感" ("暫時讀取不到資料…再試一次"). A new user has no threads; this should be an empty state with one CTA ("開始第一個討論").
3. **Studio send has no clear outcome.** After sending, the page shows "結果尚未確認。輸入已保留，請查看同一要求。", plus "查看要求" and "查看上次要求結果", while the composer still contains the sent text — users will think it failed and send again. → Show the user message in the thread, a typing/pending row, clear the composer, and if the assistant is unavailable say so with one "重試" button.
4. **Sign-up error is generic and points backwards.** "未能完成登入 / 請返回登入頁再試一次" with a "返回登入" button, shown *on* the login page. → Say what happened ("帳戶已建立，但設定未完成") and offer "再試一次" in place; don't strand a half-created account.
5. **Two flags must match.** The client needs `VITE_STUDIO_THREADS=true` and the API needs `STUDIO_THREADS=true`; if only the client flag is on, the studio renders but every call 404s with no explanation. → Expose the server state via `/api/workspace` and hide the studio UI when it's off; document both in `.env.example`.
6. **Mission page shows empty fields as "未提供"** (cash reward, deadline, platforms) and repeats the title twice and deliverables twice ("參加前確認"). → Hide empty facts; one title; keep the confirm box only in the join dialog.
7. **Two competing primary buttons** on missions: "加入任務" (magenta) and "生成內容靈感" (legacy hot pink, off-palette). → One primary; ideas as secondary; remove the leftover `#D81B60`-family colour in that component.
8. **Sidebar has 14 destinations**, with two compass icons (找任務 / 探索) and overlapping items (活動與挑戰, 品牌配對, 最新消息). → Group into 5–6: 工作室, 任務, 我的作品, 獎賞, 學院, 帳戶.
9. **Mixed-language eyebrows** in the Chinese UI ("YOUR NEXT LITTLE WIN", "SKILL DECK", "MORE WAYS TO BEGIN", "YOUR IDEAS LIVE HERE"). → Translate, or drop (AGENTS.md: avoid unnecessary labels).
10. **Register**: creator copy mixes colloquial Cantonese ("睇你上載嘅圖", "唔誇張嘅文案", "KOCmax 唔止係做任務") with formal written Chinese. Fine for social tone, but pick one per surface; the guideline requires formal 繁中 on anything brand/B2B-facing.
11. **Off-brand leftovers inside the app**: peach "下一份小獎賞" card, bright-green/grey progress bar, sprout mascot and emoji icons. The guideline allows one motif; suggest retiring the mascot from brand surfaces and using lucide icons in Soft Pink/Green chips.
12. **Level name "購物者" with a cart emoji** reads as a shopper tier, not a creator level. → Rename (e.g. 新手創作者).
13. **`/my` card opens the public mission page** instead of the creator's own submission workspace, so "提交內容" appears twice and progress isn't visible. → Link joined missions to `/my/$submissionId`.
14. **"繼續原先操作"** (end of onboarding) is vague. → "前往工作室".
15. **First load is a blank grey screen** for several seconds (no shell/skeleton before JS). → Add a static logo + spinner in `index.html`'s `#root`.
16. **Logged-in visitors to `/` are sent straight into the app**, so they never see the company site; fine for creators, but brand clients signed in to `/brand` lose the marketing page. Consider only redirecting creator roles.

## Status of fixes (PR #174)

| # | Status | What changed |
|---|---|---|
| 1 | Fixed | Never greets by email; generic greeting when no name is set. |
| 2 | Fixed | "Studio off" shows a quiet notice; real load errors keep the retry card. |
| 3 | Fixed | Unconfirmed send shows as "已送出 · 等待結果" with one "查看結果"; same text can't be re-sent. |
| 4 | Fixed | "已登入，但未完成帳戶設定" with in-place retry; no second sign-up. |
| 5 | Fixed | `studio_disabled` gets a plain notice on home and the starter; both flags documented in `.env.example`. |
| 6 | Partly | Title shown once; deliverables listed once. Missing cash/deadline still read "未提供" on purpose (D09 contract: unknown must not look like zero). |
| 7 | Fixed | "生成內容靈感" is secondary; one magenta primary. |
| 8 | Fixed | Sidebar grouped into 創作, 任務, 獎賞, 學習與動態, 帳戶; Explore has its own icon. |
| 9 | Fixed | All English eyebrows translated. |
| 10 | Fixed | Cantonese strings in the creator app and live public pages rewritten in written Chinese. |
| 11 | Fixed | Mascot replaced by the brand ring-and-disc motif; peach surfaces and progress bars use brand colours; studio, level and template emoji replaced by lucide icons. |
| 12 | Fixed | L0 is now "新加入創作者 / Newcomer" with ✨ instead of 🛒. |
| 13 | Revised | `/my/$submissionId` only serves active-workspace missions (already linked). Legacy missions now open at `#my-submission` on the mission page; heading "你的提交". |
| 14 | Fixed | "回到剛才的頁面" (it returns to the requested page, so "前往工作室" would be wrong). |
| 15 | Fixed | Static branded loader in `index.html` plus the same loader as the router's pending view. |
| 16 | Fixed | With the studio shell, `/` shows the company site to everyone; signed-in visitors get "進入工作室" in the header. |

## Later work in PR #174

- **Admin and staff screens:** brand layout pass (adFocate lockup in the side nav, Deep Black wallet card, grey status chips, slim journey banner, task icons in brand tints).
- **Admin in Chinese:** all admin labels, statuses, risk levels, score names, content types, audit event names and the creator detail page (proof panel, social stats, mission history) translate through `src/lib/adminLabels.ts`; English shows when EN is chosen.
- **Brand portal:** mission types, platforms and effort levels show as words (原創內容, 小紅書, 低/中/高) instead of codes; this also covers the admin mission list and the shared mission editor.
- **Creator studio:** remaining English labels translated (explore steps, More menu, portfolio types, notification label).
- **Terms:** Chinese copy uses 簡報, 短片 and 經驗值 instead of Brief, Reels and XP. Seeded Academy content gets the same change through `supabase/migrations/20261211120000_academy_chinese_terms.sql`, which still has to be run by hand on the live database.
- **Cantonese removed:** the old pre-shell Home, Brands, Creators and Earn pages, a few creator app and notification strings, and the server's match reasons now use written Chinese. The AI prompt that rewrites match reasons asks for written Chinese too. Generated social hooks (`server/lib/hookGen.ts`) and the AI prompt that polishes them use written Chinese too.
- **Academy icons:** guides, playbooks, resources and courses show a lucide icon chosen from the staff-entered emoji (`src/components/AcademyIcon.tsx`); unknown emoji fall back to a book icon, and the admin editor previews the icon next to the field.
- **Contact page:** a real form (topic, name, company, email, message) that opens the visitor's email app with a draft to business@adfocate.com. Nothing is stored or sent by the site, and the page says so; it never claims a message was received. Direct email, copy-email and phone (+852 3622 5388) are listed; emoji and the English eyebrow are gone.

## Not done / still open

- Copy marked 待確認 in the guideline (positioning line "Creator marketing that works like a system") is not used.
- Client logo wall from the mockup is not included: the guideline requires authorisation before naming clients.
