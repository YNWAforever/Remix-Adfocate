# Studio Skill Planner shadow evaluation with OpenCode Go

**Status: prepared, not yet run.** The process needs an explicit `OPENCODE_GO_API_KEY` in its environment. No OpenCode Go credential is present in the normal evaluation shell, and the previous measured attempt ended when the account allowance returned HTTP 429.

## Purpose

Run the corrected 120-case bilingual shadow evaluation with the explicit OpenCode Go transport. This measures routing agreement, malformed output, latency and reported token usage. It does not expose creator data, offer tools, sign plans, dispatch work or write application data.

The previous private result and six routing mismatches are summarised in [`docs/review/2026-12-16-opencode-go-shadow-evaluation.md`](../review/2026-12-16-opencode-go-shadow-evaluation.md). The prompt and validation changes made after that run need one fresh measured pass.

## Preconditions

- Use only the generated fixture cases in `skillPlanRoutingCases`.
- Confirm no real creator conversation, brand memory, source body or account value enters the process.
- Supply `OPENCODE_GO_API_KEY` from the operator's local secret store for this process only. Never commit it, place it in a command argument or paste it into chat.
- Set `OPENCODE_GO_MODEL=deepseek-v4.1-flash-fast` for comparison with the first two measured runs. Without an override, the transport uses `deepseek-v4.1-flash`.
- The transport has a fixed OpenCode Go endpoint and ignores Vercel AI Gateway variables.

## Command

Run from the repository root in PowerShell:

```powershell
$env:OPENCODE_GO_MODEL = "deepseek-v4.1-flash-fast"
# Load OPENCODE_GO_API_KEY from the approved secret store without printing it.
New-Item -ItemType Directory -Force .codex-tmp | Out-Null
$report = ".codex-tmp/opencode-go-shadow-$(Get-Date -Format yyyyMMdd-HHmmss).json"
npx vite-node --script scripts/studio-skill-plan-shadow-eval.ts scripts/providers/opencode-go.ts --timeout-ms=20000 --median-budget-ms=1500 > $report
if ($LASTEXITCODE -ne 0) { Write-Error "Evaluation failed or missed an acceptance gate. Inspect $report" }
```

`.codex-tmp` is ignored by Git. Keep the raw report private. The evaluation uses no database or hosted application route.

Without an explicit provider module, `npm run studio:plan-shadow` runs only the deterministic fixture and performs no network request.

## Acceptance gates

The command exits nonzero on any failed gate. A passing report must show:

| Gate | Required |
| --- | ---: |
| `total` | 120 |
| `passed` | 120 |
| `failed` | `[]` |
| `shadow.simpleDirectRate` | at least 0.95 |
| `shadow.planRecall` | 1 |
| `shadow.invalidResponses` | 0 |
| `shadow.timeouts` | 0 |
| `shadow.providerErrors` | 0 |
| `shadow.rejectedToolCalls` | 0 |
| `agreement.matched` | 120 of 120 |
| `latency.planMedianMs` | at most 1500 |
| `execution` | `shadow_only`, zero tools offered or executed, zero plans signed, zero application writes |

Review `shadow.stepMismatches`, `latency.p95Ms`, `latency.maxMs` and `usage` even when all gates pass. Report unavailable usage as unavailable. Do not infer model quality for live creator conversations from this offline fixture run.

## Failure handling

- Stop after an authentication failure, HTTP 429 or provider outage. Do not loop or change account billing.
- Treat invalid provider output as a failed evaluation, not a parser problem to bypass.
- Keep raw fixture prompts out of issues and pull requests unless the report is explicitly sanitised.
- A passing run supports only a separately reviewed, explicitly enabled preview decision. It does not enable production planning, brand memory persistence or a database migration.

## Current rollout boundary

The shared planner and preview gate remain disabled in production. No allowlisted actor, host-injected provider or preview flag is configured by this runbook. Brand memory activation and `#185` stay separate.
