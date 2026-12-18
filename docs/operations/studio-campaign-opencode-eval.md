# Campaign grounding evaluation

The runner sends four synthetic campaign fixtures through the existing assistant prompt and OpenCode Go. It scores whether the reply names the confirmed campaign and audience, asks a question, and avoids promotions or prices that are not in the fixture.

The same four fixtures can run through a mock provider in tests. That checks the assistant prompt and scorer without a network call. Set `OPENCODE_GO_API_KEY` in the process environment before running `npx vite-node --script scripts/studio-campaign-opencode-eval.ts`. Do not put the key in chat, Git, or a command argument. The current process, user environment, machine environment, and `.env.local` do not contain that key, so no live evaluation has run.

Production composition still passes no campaign pilot runtime. `#185` stays on hold.
