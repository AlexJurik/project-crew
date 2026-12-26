# Setup: discovery, roles & confirmation

Lead with what discovery found—never ask what you can read. Use multiple-choice or compact tables with `(Recommended)` first and room for custom answers.

## 1. Recon first
Run `node <this-skill>/scripts/tooling.mjs discover <workspace> --json` and inspect each repo (stack, test/lint/build/deploy scripts, CI, default branch, existing `AGENTS.md`/rules, data sources), sibling `crew.json` files, and the reachable MCPs and CLIs.
`discover` reports only neutral facts about the machine. Find the scheduler, the git host CLI and the agent CLIs with your own shell, and note how the agent CLIs are installed (you need that for the [machine layer](platform.md)).
For any coding agent CLI you see on `PATH`, read its `--help` yourself to draft its `tooling.agents.<id>` template (`run`, `prompt`, `report`, `models`)—never make the owner write JSON templates from scratch.

## 2. Built-in roles & unlimited custom agents

Every crew gets `<slug>` (parent + `reference.md` + `ops.md` + `decisions.md` + `writing.md`) and the board skill `<slug>-board` (+ `proposing.md`). **All built-in roles below are optional** and can run on-demand (`schedule: ""`) or on a schedule only when the owner opts in:

| Built-in key | Skills | Purpose | Default schedule | Source |
|---|---|---|---|---|
| `implementation` | `-issue` (+ `-design`, `-build`, `-review` if four-eyes) | Sizes & builds **Ready for agent** issues into open PRs | On demand | — |
| `prHygiene` | `-pr-hygiene` | Check PR metadata (conflicts, CI, 14d stale, unlinked) | On demand | `pr-hygiene` |
| `productOwner` | `-product-owner` | What would make the project more useful | Mon 10:00 | `product-owner` |
| `scaling` | `-scaling` | What breaks, slows down or gets expensive with growth | Wed 10:00 | `scaling` |
| `marketing` | `-marketing` | How more of the right people find it | Tue 10:00 | `marketing` |
| `sales` | `-sales` | What turns interest into customers | Fri 10:00 | `sales` |
| `dailyDigest` | `-daily-digest` | Yesterday's numbers and anything unusual | Daily 08:30 | `daily-digest` |
| `unslopUi` | `-unslop-ui` | UI rules for agents that design, build, review or audit screens. Offer it when a repo has a user interface | None | — |

`productOwner`, `scaling`, `marketing`, `sales` and `dailyDigest` are starters: set `roles.<key>.purpose` to say what the role is for in this project. Offer only the ones that fit it.

**Custom agents (`custom[]`):** The owner can add **any** specialist agent—not limited to the table above. For each custom agent ask only:
- `slug` & `title` (e.g. `support-triage`, `docs-keeper`, `qa-scout`, `security-auditor`)
- `purpose` (1 crisp sentence: its mission)
- its kind: proposes (`proposesOnly: true`, Triage/Needs decision proposals only), delivers (`delivers`: one sentence on what a run leaves behind besides proposals and PRs, such as a report or a published draft) or builds (neither: PRs/artifacts directly)
- `schedule` (cron/RRULE, or omit for on-demand), optional `name` (the job's full name when the default `<project.name> <title lower-cased>` doesn't fit) and optional dedicated `agent`/model override
- where it runs: `project.root` (default), a repo's checkout (`workspace.repo`), or a new worktree of that repo each run (`workspace.newWorktreeFrom`, such as `origin/main`). Built-in roles take `workspace` too.

*Guidance:* Fewer high-signal roles beat noisy ones. Recommend starting with `implementation` + `prHygiene` + 1–2 strategic/custom roles the owner will actually read.

## 3. Compact confirmation (2 quick exchanges)

**Exchange 1 — Confirm discovered setup + choose roles:**
Present ONE pre-filled table covering:
- Project summary, who it serves, goal, timezone (markets and languages when they matter), owner name, `slug`, `skillsRepo.path`
- Discovered repos, default branches, git host CLI (`gh`/`glab`)
- The board: which tool (ask; recommend the one the session's connected tools and sibling crews point to, never assume one), the project's place on it, and whether that place is shared with other products ([board-setup.md](board-setup.md))
- Discovered device tooling: OS, scheduler (whichever the owner uses, or by hand), agent CLI command templates, worker shape (`run` / `background` / `none`), a screenshot tool if there is a UI, how agents reach the board, `skillDirs`, `instructionFiles`, unattended permissions strategy (allow-list in agent settings recommended over skip-permissions flags)

Ask the owner to: (a) correct any row, (b) pick built-in roles + describe any custom agents they want, and (c) confirm private GitHub/remote repo for `skills/`.

**Exchange 2 — Role inputs, models & product guardrails:**
1. **Model picks (`Picking models`):** Never invent model IDs. Run `node <this-skill>/scripts/models.mjs <crew.json> --list <agent>` when `models` is configured, else ask the owner for valid IDs. Ask in one batch for: `design`, `build`, `review` (different agent if two exist for independence), and `automation` (plus any per-role cheap overrides). Verify with `node <this-skill>/scripts/models.mjs <crew.json>`.
2. **Role inputs** (only for chosen roles & only what discovery missed): its read-only sources, limits (legal, spend), core flows (for four-eyes sizing), working hours.
3. **Product guardrails:** "never get wrong" facts (rule 3.7), owner-only prod commands (rule 3.5), durable taste/rejection principles (`decisions.md`), how the owner wants to be written to (`writing.md`), code-style rules, known quirks.

## 4. Write the roles
Fill each role skill from the project itself:
- **Read first:** the real files, queries and tools, tested once.
- **Judge:** what good looks like here. A library cares about its API and adoption, an app about its daily flows, an internal tool about the people using it. Useful questions:
  - Product owner: where do people give up, what do they ask for, what do alternatives do better?
  - Scaling: what breaks first at ten times the load, and what slows every change?
  - Marketing: how do people find it today?
  - Sales: who fits best, and where does interest stall?
  - Digest: which two numbers matter, against the day before and the last 7 days?
- **Deliver:** what the owner will actually read.

Keep each role under a page. Leave out anything an agent would do anyway.
