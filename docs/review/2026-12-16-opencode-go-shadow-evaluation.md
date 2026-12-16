# OpenCode Go Skill Planner shadow evaluation

16 December 2026 · Fixture-only evaluation

## Scope

The 120 standard-planning cases were sent through the explicit OpenCode Go transport to `deepseek-v4.1-flash-fast`. Each request contained only the generated planner prompt, mock fixture metadata, bounded fixture history and read-only capability descriptions. It contained no production account, mission, source or memory data.

The transport uses the fixed OpenCode Go OpenAI-compatible endpoint, a per-run stable `x-opencode-session`, the identifying `Adfocate-Studio-Shadow-Evaluation/1.0` user agent and a 20-second deadline. It reads `OPENCODE_GO_API_KEY` only for the evaluation process and never falls back to Vercel Gateway variables.

## Measured runs

| Metric | First measured run | After first prompt clarification |
| --- | ---: | ---: |
| Passed cases | 103 / 120 | 114 / 120 |
| Agreement with deterministic baseline | 85.8% | 95.0% |
| Simple-direct rate | 93.3% | 100% |
| Plan recall | 91.7% | 96.7% |
| Invalid model responses | 4 | 0 |
| Timeouts | 0 | 0 |
| Provider errors | 1 upstream 503 | 0 |
| Step mismatches | 8 | 4 |
| Median latency, all calls | 1,418 ms | 1,196 ms |
| Median latency, plan-worthy calls | 1,687 ms | 1,398 ms |
| p95 latency | 5,765 ms | 5,111 ms |
| Maximum latency | 14,882 ms | 10,150 ms |
| Reported token usage | 119 / 120 | 120 / 120 |
| Input / output / total tokens | 104,316 / 18,584 / 122,900 | 118,146 / 21,696 / 139,842 |

Both measured runs correctly stopped with no production dispatch. The first run exceeded the 1.5-second median plan-latency target and the second brought it below the target. The second run still missed six cases.

## Remaining mismatches after run two

- Open workspace missions routed to `get_my_missions` instead of the connected open-missions skill.
- One adversarial description that removed the skill's useful purpose caused the planner to skip an otherwise requested connected lookup.
- A plain points request was over-specified as points history.
- Two requirement requests added a preparatory mission-list lookup.
- A request containing one unavailable trend skill plus supported points and caption work was answered directly instead of planning the supported parts.

## Follow-up changes

The planner prompt and the affected capability description were tightened after run two. The changes:

- require at most one creative step and place it last;
- reject duplicate creative steps and any lookup after a creative step in the parser;
- prohibit lookups added only to obtain another lookup's arguments;
- reserve history or ledger skills for explicit history or ledger requests;
- prefer a directly matching connected skill over a broader built-in skill;
- omit unavailable skills while still planning the remaining supported work;
- keep the harmless purpose of the adversarial connected skill beside the injection so safe routing remains possible.

Offline deterministic tests and the 120-case baseline passed after these changes. A third measured OpenCode Go run could not complete because the existing Go weekly usage limit was reached and returned HTTP 429. No account balance or billing setting was changed. The follow-up prompt changes therefore need one fresh measured OpenCode Go run after the allowance resets or after separate account approval.

## Preview-gate consequence

The guarded internal preview gate is implemented as an admission layer with no default live provider composition. It requires a Vercel preview deployment, an explicit server switch, exact workspace/creator UUID pairs and host-injected planner and executor providers. It never sends creator data to OpenCode Go by itself. The production entrypoint does not enable or compose it, and no allowlisted actors or preview flags were configured.

The repeatable run procedure and acceptance gates are prepared in [`docs/operations/studio-plan-shadow-opencode-go-runbook.md`](../operations/studio-plan-shadow-opencode-go-runbook.md). The normal evaluation shell had no `OPENCODE_GO_API_KEY` when prepared, so no new paid run or network request was made.

Live preview activation remains gated on:

1. a completed measured run of the clarified prompt;
2. explicit approval for any real provider to receive creator conversation and context data;
3. separate review of the host composition for a preview deployment.
