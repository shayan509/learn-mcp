# Step 00: Readiness Check

## Tool versions
- `node`: v24.18.0 (works fine for now, might need 24.22.1+ later for inspector)
- `npm`: 12.0.2 (using `npm.cmd` in powershell)
- `git`: 2.55.0.windows.3
- `wrangler`: 4.168.0

## Checks

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | yes | already set up fork and pushed step 01 |
| 2. The terminal | yes | checked versions, new terminal doesn't keep env vars |
| 3. Reading TypeScript | yes | safeParse fails on 2.5, await waits for fetch, 404 returns error text |
| 4. HTTP, JSON and APIs | yes | curl.exe got 200 json, default_branch is main, missing repo = 404 |
| 5. SQL basics | yes | returns Karachi Foods \| 500 (50 filtered out by WHERE) |
| 6. Keeping secrets safe | yes | .dev.vars locally, wrangler secret put in prod, rotate leaked keys first |
| 7. Working with AI coding agent | yes | set never commit/push rule, using Antigravity + Claude/ChatGPT free |

## Reflection
- **Learned:** basic checks for git, ts, sql, curl, and not leaking keys in .dev.vars.
- **Hard:** npm.ps1 was blocked in powershell so had to use npm.cmd.
- **Next on my own:** commit/push this and start step 02.

