# Setup: discovery, roles & confirmation

Lead with what discovery found—never ask what you can read. Use multiple-choice or compact tables with `(Recommended)` first and room for custom answers.

## 1. Recon first
Run `node <this-skill>/scripts/tooling.mjs discover <workspace> --json` and inspect each repo (stack, test/lint/build/deploy scripts, CI, default branch, existing `AGENTS.md`/rules, analytics/SEO/DB access).
`discover` reports only neutral facts about the machine. Find the scheduler, the git host CLI and the agent CLIs with your own shell, and note how the agent CLIs are installed (you need that for the machine layer, section 4).
For any coding agent CLI you see on `PATH`, read its `--help` yourself to draft its `tooling.agents.<id>` template (`run`, `prompt`, `report`, `models`)—never make the owner write JSON templates from scratch.

## 2. Built-in roles & unlimited custom agents

Every crew gets `<slug>` (parent + `reference.md` + `ops.md` + `decisions.md`) and the board skill `<slug>-board` (+ `proposing.md`). **All built-in roles below are optional** and can run on-demand (`schedule: ""`) or on a schedule only when the owner opts in:

| Built-in key | Skills | Purpose | Default schedule | Source |
|---|---|---|---|---|
| `implementation` | `-issue` (+ `-design`, `-build`, `-review` if four-eyes) | Sizes & builds **Ready for agent** issues into draft PRs | On demand | — |
| `prHygiene` | `-pr-hygiene` | Check PR metadata (conflicts, CI, 14d stale, unlinked) | On demand | `pr-hygiene` |
| `productOwner` | `-product-owner` | Metrics, PMF, market/competitor leverage, product proposals | Mon 10:00 | `product-owner` |
| `scaling` | `-scaling` | 10× bottlenecks, reliability, cost, security, architecture refactors | Wed 10:00 | `scaling` |
| `marketing` | `-marketing` | Search, high-intent content, conversion, social, AI visibility | Tue 10:00 | `marketing` |
| `sales` | `-sales` | Funnel, channels, leads, outreach drafts, offers, partnerships | Fri 10:00 | `sales` |
| `dailyDigest` | `-daily-digest` | Yesterday's numbers vs day/week prior; flags anomalies | Daily 08:30 | `daily-digest` |

**Custom agents (`custom[]`):** The owner can add **any** specialist agent—not limited to the table above. For each custom agent ask only:
- `slug` & `title` (e.g. `support-triage`, `docs-keeper`, `qa-scout`, `security-auditor`)
- `purpose` (1 crisp sentence: its mission)
- its kind: proposes (`proposesOnly: true`, Triage/Needs decision proposals only), delivers (`delivers`: one sentence on what a run leaves behind besides proposals and PRs, such as a report or a published draft) or builds (neither: draft PRs/artifacts directly)
- `schedule` (cron/RRULE, or omit for on-demand), optional `name` (the job's full name when the default `<project.name> <title lower-cased>` doesn't fit) and optional dedicated `agent`/model override
- where it runs: `project.root` (default), a repo's checkout (`workspace.repo`), or a new worktree of that repo each run (`workspace.newWorktreeFrom`, such as `origin/main`). Built-in roles take `workspace` too.

*Guidance:* Fewer high-signal roles beat noisy ones. Recommend starting with `implementation` + `prHygiene` + 1–2 strategic/custom roles the owner will actually read.

## 3. Compact confirmation (2 quick exchanges)

**Exchange 1 — Confirm discovered setup + choose roles:**
Present ONE pre-filled table covering:
- Product summary, customers, goal, markets/languages, timezone, owner name, `slug`, `skillsRepo.path`
- Discovered repos, default branches, git host CLI (`gh`/`glab`)
- The board: which tool (ask; recommend the one the session's connected tools and sibling crews point to, never assume one), the project's place on it, and whether that place is shared with other products ([board-setup.md](board-setup.md))
- Discovered device tooling: OS, scheduler (whichever the owner uses, or by hand), agent CLI command templates, worker shape (`run` / `background` / `none`), browser tool, how agents reach the board, `skillDirs`, `instructionFiles`, unattended permissions strategy (allow-list in agent settings recommended over skip-permissions flags)

Ask the owner to: (a) correct any row, (b) pick built-in roles + describe any custom agents they want, and (c) confirm private GitHub/remote repo for `skills/`.

**Exchange 2 — Role inputs, models & product guardrails:**
1. **Model picks (`Picking models`):** Never invent model IDs. Run `node <this-skill>/scripts/models.mjs <crew.json> --list <agent>` when `models` is configured, else ask the owner for valid IDs. Ask in one batch for: `design`, `build`, `review` (different agent if two exist for independence), and `automation` (plus any per-role cheap overrides). Verify with `node <this-skill>/scripts/models.mjs <crew.json>`.
2. **Role inputs** (only for chosen roles & only what discovery missed): read-only prod DB/analytics/billing/SEO queries, outreach legal rules, critical daily-use flows (for four-eyes sizing), working hours.
3. **Product guardrails:** "never get wrong" facts (rule 3.7), owner-only prod commands (rule 3.5), durable taste/rejection principles (`decisions.md`), non-English writing rules, known quirks.

## 4. Generate the machine layer
After the interview, write `<skills>/automations/platform.mjs` for this machine, following [platform.md](platform.md): run `node <this-skill>/scripts/platform-check.mjs <skills>/automations/platform.mjs` until every line is `ok`, and record `tooling.platform` (`osType`, `about`) in `crew.json`. project-crew ships no code for an operating system: this module is the only place it lives.

Then run `node <this-skill>/scripts/tooling.mjs check <crew.json>` before showing the final execution plan.
