# Creator Studio conversation audit

13 December 2026 · Adfocate · Traditional Chinese and English

## What I saw

I reviewed [the public site](https://adfocate-2.vercel.app/), the signed-in [Creator Studio](https://adfocate-2.vercel.app/creator), an existing Adfocate conversation, and a [reference chat](https://aigc-chat.vercel.app/). The code review covered the [Creator Studio implementation on main](https://github.com/YNWAforever/Remix-Adfocate/tree/0713a4eee4787eb7e30c369200f8f49979064a83/src/components/studio).

The public site gives creators a clear way into the studio. Once inside, I counted 14 sidebar destinations. Before typing a word I could select a mission, choose a topic, pick from four growth skills, or browse ten prompt templates. Sending opened a second page with another composer. A previous request showed an unresolved reply and the text still in the composer. I could see the failure state but could not determine the provider failure from the screen.

In the reference, choosing a starter populated a draft. The example conversation collected missing details, presented a proposal, and let the user revise or confirm it in place. Brand settings opened over the same chat. These are the interactions worth bringing across. Adfocate has its own authorization rules, mission reviews, source permissions and rewards.

## Continuity and control

| Severity | Location | Before | After | Why |
| --- | --- | --- | --- | --- |
| High | `src/routes/_app.creator.index.tsx:25`, `src/routes/_app.creator.chats.tsx:33` | A second page and a send flag in the URL | One conversation at `/creator?c=<id>`. Old bookmarks open safely. | Opening a link should never send a prompt. |
| High | `src/components/studio/StudioWorkspace.tsx:254` | A failed streamed request could lead to an invalid result check. | Distinct handling for requests that never started, unresolved results and explicit retries | Preserve the draft and avoid duplicate work. |
| Medium | `src/components/studio/StudioWorkspace.tsx:400`, `src/lib/studio/conversation.ts:13` | The creator had to type a choice or move to a separate editor. | Select an option and edit the draft. Review and save the brief below the transcript. | Picking an option makes no external change. |

## Discoverability and privacy

| Severity | Location | Before | After | Why |
| --- | --- | --- | --- | --- |
| High | `src/components/studio/StudioHome.tsx:67`, `server/lib/assistant/chat.ts:70` | Topics and skills competed with the first question. | A single composer accepts a mixed goal. The assistant can combine available read-only tools. | Creators can describe an outcome in their own words. |
| Medium | `src/components/studio/StudioFrame.tsx` | Frequent actions were buried under one menu. | Mission discovery, active work, library, tools and rewards open over the chat. | Creators can check requirements without losing a draft. |
| Medium | `src/components/studio/StudioBrandSettings.tsx:27`, `server/lib/studio/assistantContext.ts:17` | No reusable brand context in chat | Each brand has its own history, voice, audience, visual style and approved preferences. | Reduce repeated briefing and keep clients separate. |
| Medium | `src/components/studio/conversation.css:143` and `:155` | On the first mobile pass, the save bar overlapped a field and menu actions wrapped side by side. | Scrollable form body and separate menu rows | Keep actions reachable on a phone. |

## Where existing creator functions live

| Creator goal | Entry in Studio | Connected workflow |
| --- | --- | --- |
| Find a suitable opportunity | 找任務 | Search missions and compare platforms, requirements, points and deadlines. Open the existing mission page to apply or join. |
| Finish a task | 我的任務 and 繼續任務 | Filter pending work or see all statuses. Active submissions retain their workspace and legacy work retains its mission page. |
| Return to an idea or brief | 最近對話 and 作品庫 | Search the current page of history, preview saved versions with source checks, copy available text or reopen the original conversation. |
| Create and improve a post | 創作工具 and the image button | The original ten prompts and four growth skills remain available. A local image stays in the browser. Only text explicitly added to a draft can be sent. |
| Track progress | Points in the header and 成長與獎賞 | View XP, level, badges, reward costs and points remaining. Wallet, earnings, redemption history and the shop retain their original screens. |
| Learn and discover | 更多功能 | Reach challenges, brand matching, academy, Explore and news. |
| Manage identity | Account, bell and 更多功能 | Open notifications, passport, connected accounts, profile and privacy. Brand settings remain separate from the public profile. |

On phones, the bottom navigation keeps Studio, missions, work, library and more within thumb reach. The points balance opens rewards. Closing a panel keeps the current conversation and unsent text. A suggestion only fills the composer. Sharing and submission keep their separate confirmation steps.

The public review uses sample missions, points and notifications. It provides read-only examples for features that need a connected account. It cannot join a real mission, redeem points, connect accounts or submit a brief.

## Try a complete conversation

Use the PR preview or local Studio fixture to try the whole flow. The hosted preview at `/creator` uses sample replies and keeps changes in memory until refresh. Its `/creator/login` page offers a direct entry without accepting credentials. On a database with the original Studio schema, start at step 2 and skip steps 3 and 6. The composer, editable suggestions, history and briefs work independently of brand storage.

1. Open **設定 · 我的品牌** and name a café. Add a tone of voice, then save.
2. Send **幫我寫新店開張的 IG 貼文。記住：我喜歡用親切的廣東話。**
3. Choose **記住這個偏好** to review, edit and approve the wording. The preference is optional.
4. Choose a suggested direction, add **改成 30 秒短片** and send. The conversation URL stays the same.
5. Select **編輯成簡報**, make a change and save privately. Transferring sections to a mission has a separate preview and confirmation. Final submission stays in the existing mission workflow.
6. Change brands, then return to the original one. Reopen the chat and review **設定 → 記憶**. Memory can be paused, edited or removed. The original messages remain.

## What Buyer OS can reuse

Reuse the composer, option parsing, review interaction and brand profile shape. Map each buyer thread to the authorized workspace, project and brand on the server. A useful first scenario is “Find Hong Kong coffee creators, compare their audiences, and draft an invitation.” Return a shortlist in the thread, let the buyer change the selection and wording, and show the exact recipients before any invitation goes out. Buyer OS needs its own permission checks and data tools. No Buyer OS files were changed.

## Release and evidence

- **The Phase 3 release still contains 67 migrations.** The chat works on that schema. Brand controls appear only when profile storage is available. A permissions error stays an error, and a request for a named brand never falls back to personal history.
- [Brand storage proposal](../../supabase/proposals/studio-brand-profiles/manifest.json) and [its SQL](../../supabase/proposals/studio-brand-profiles/20261213001000_studio_brand_profiles.sql) are outside the active migration directory. The PostgreSQL fixture exercises both the existing chats and the proposed upgrade. The proposal has no production approval.
- For a later database release, reconcile the proposal with any other pending changes, register it in the release manifest, and follow the approved migration workflow. Existing chats stay under My Brand. Verify a profile save, a cross-brand switch, and a new assistant turn in staging before activating it in production.
- The existing `VITE_STUDIO_SHELL`, `VITE_STUDIO_THREADS` and `STUDIO_THREADS` flags still control access. External providers and signed proposals retain their own configuration. The UI never enables them.
- `VITE_STUDIO_REVIEW=true` is scoped to the review branch. The sample entry builds only for Vercel Preview with both Studio UI switches enabled and neither Supabase browser setting present. Production and connected previews retain the real sign-in flow. This review does not create a user session, invoke a model, or submit work to a mission.
- Cross-chat memory uses approved preferences only. Suggestions recognize common Cantonese, Chinese and English preference phrases in the creator’s own message. The assistant can offer two or three lettered options. Other answers have follow-up prompts. This approach depends on the response format. The ordinary text composer remains available.
- Desktop and phone walkthroughs of the new UI used sample conversations and local replies. The local demo resets on refresh. I inspected the live sites without posting messages or changing account settings.
- The local Studio and assistant tests use fixtures for the database and model. The GitHub integration job also exercises the current schema on a disposable Supabase stack. Production JavaScript excludes the local preview controls and sample responses.
- Not verified — paid or connected tools, live provider reliability, production migration, physical phone keyboards, animation playback at reduced speed or production deployment. Before rollout, verify a real provider turn in staging and reopen it after a reload.

Approve for local review.
