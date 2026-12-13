# Creator Studio copy and brand memory · 13 December 2026

**Local staging passed. Production database release remains on hold.** This review covers the Studio prompt change on top of [#197](https://github.com/YNWAforever/Remix-Adfocate/pull/197). The SQL proposal, active migrations, provider configuration and deployment workflow are unchanged.

## What changed

Creator Studio now requires explicit support for promotions and product claims in every option, question, caption and brief. A launch alone supplies no offer. Voice and preferences guide the writing style. If a requested factual claim is essential but missing, Studio should ask for the detail without suggesting an answer. Otherwise it should keep drafting with an invitation or occasion.

## Same five prompts, new instructions

Five fresh OpenCode Go subagents used `opencode-go/deepseek-v4.1-flash`. Each received one generated Studio conversation. The creator messages, brand data and preference states matched the prior test exactly. Only the system prompt changed.

| Case | First run | Retest |
| --- | --- | --- |
| New café, no promotion in brief | A choice advertised an unconfirmed limited offer. | Both choices invited readers to the opening. No offer was added. |
| New beans, approved opener | The model turned the requested voice into a flavor description. | “浪花早晨，小島咖啡有新豆，邀請你嚟試。” |
| Memory paused | The answer added aroma and an energizing effect. | The answer invited the reader to have coffee. |
| Separate tea brand | The reply echoed the voice adjectives. | It used the tea brand name and invited the reader to enjoy tea. |
| Coffee preference removed | The wording implied an aroma. | The answer invited the reader to try the requested hand brew. |

Only the active preference case received and returned **浪花早晨**. The two opening options were safe but similar. This is one sample per case. Model responses can vary. The prompt guides generation and cannot guarantee factual accuracy.

## Verification and release status

- Studio accepted the recorded replies only on an exact match of the model input messages. All five saved replies matched their respective questions and brands after a fresh mobile sign-in. Both options remained selectable. Reopening did not repeat the preference suggestion or send another turn. The replay made 162 local API requests without reported UI or API errors.
- The model calls used isolated subagents. Direct API authentication, live streaming and live tool calling remain unverified. No Vercel AI Gateway requests were made.
- The local regression run passed 424 tests across 47 files. Three tests in `server/test/assistant.test.ts` require a separately configured Supabase integration target and were skipped in that run. The prompt tests exercise the English and Chinese provider inputs, including confirmed terms. The five model cases cover missing terms.
- The separate two-cluster rehearsal used a local model stub. A contended change stopped at the 300 ms lock limit without partial installation. The uncontended change took 24.4 ms locally. It preserved 1,002 existing chats. Archive checksums and all 13 table comparisons matched, including two populated shares. All 30 catalog checks passed after restore. Both clusters used one host.
- At 13:19 Singapore time the read-only target check matched the 21 expected migration records, found no schema blockers and returned `HOLD`. Recheck in the approved change window.

Follow the [brand release runbook](2026-12-13-studio-brand-release.md) for the separate release path, target identity, recovery point, explicit approval and postflight. No live database change is part of this review.
