# project-crew changelog

Changes are grouped by commit date, newest first. Follow the commit links for implementation details.

## 2026-12-28

- The issue worker picks issues by state. The owner identity is used for the scope labels. **Upgrade (mode C):** the usual template update; also update the owner identity line in `<slug>/reference.md`.

## 2026-12-27

- Before and after screenshots of a visible change go in the issue's handoff comment, and the PR links to the issue. Workers return the files and the parent uploads them. **Upgrade (mode C):** write in `<slug>/reference.md` how an agent uploads an image to an issue, then the usual template update.
- The `unslopUi` skill takes in rules from [deslop-ui](https://github.com/gwevans/skills): real data only (W7), upgrade offers (L6), page width (Y6), padding and scrollbars (Y7), logos (C4) and charts (C5). Several existing rules say more; their IDs are the same. **Upgrade (mode C):** the usual template update.

## 2026-12-26

- A background worker keeps its real status while its runner can't be reached, for example during a restart. Before, any unclear answer from the status command was saved as `failed`, so the parent started a second worker for the same work. The status command now has an exit code for this, 7 (the last stdout line says why). `wait` keeps asking for up to 7 minutes, then reports `waiting` with the reason; the next `wait` returns the worker's real result. A status command that gives no answer in 2 minutes counts as unreachable too. The full contract is in `references/automations.md`. **Upgrade (mode C):** the usual template update; a crew with `background` workers also makes its own status command exit 7 when the runner can't be reached. Until then, that crew's workers behave as before.
- The owner answers a scope question in one step: the label `scope-approved` accepts the deviations in the latest decision request, `scope-rejected` keeps the agreed criteria. The issue worker accepts a label only when the issue history shows the trusted owner identity added it after that request, records the decision and removes the label. An open scope question gets one `[parent] Reminder`; after that, a queue run passes over the issue. Before, a move to **Ready for agent** could not approve a scope change, so the worker asked again on every run. **Upgrade (mode C):** create the two labels on the board (owner only), write the owner identity and how to read the issue history in `<slug>/reference.md` (`references/board-setup.md` section 3), then the usual template update. A crew that already wrote these lines by hand keeps its own where the merge shows a conflict.
- New optional role `unslopUi`: a `<slug>-unslop-ui` skill with UI rules and steps for building, reviewing and auditing a screen. The rules cover extra text, badges, dialogs, layout and loading. The parent skill points UI work to it, and the design, build and review workers load it. It can't be scheduled. **Upgrade (mode C):** nothing changes until the crew sets `roles.unslopUi` to `true` (mode B); then fill the product's exceptions in the new skill.

## 2026-12-24

- The crew owns its content: `update.mjs` leaves role skills, `reference.md`, `decisions.md` and `writing.md` as they are and lists them as `yours`. Changes in `crew.json` are merged in.
- The starter roles share one template, filled in for the project at setup. `roles.<key>.purpose` says what a role is for.
- How to write for the owner moves from Section 5 of the parent skill to `writing.md`. **Upgrade (mode C):** put the crew's own writing rules from Section 5 in the new file.
- Shared skills point to `reference.md` for how to run, verify and prove a change. **Upgrade (mode C):** state there what proof a change needs (screenshot sizes, themes), and name the crew's code-style skill in rule 3.4.
- `run-job.mjs` is rendered, and named in `ops.md` and the job specs, only when jobs start through it.
- `tooling.browser` is optional: leave it out when the project has no UI.
- Proposing roles back outside claims with a link and date, and send an exploitable security flaw to **Needs decision** without exploit steps.
- Agents pull issues by priority, then oldest, and set a missing priority by type. **Upgrade (mode C):** check that the agents' board access may set priorities.
- The issue worker's precheck runs the two commands in `tooling.precheck` (`working`, `ready`) on every board. **Upgrade (mode C):** agree both commands before `--write` (`references/board-setup.md` section 5).

## 2026-12-23

- A four-eyes design with High confidence and no change to the acceptance criteria is approved automatically: the parent posts the design note and starts the build. Medium or Low confidence, or any scope change, still waits in **Needs decision**. **Upgrade (mode C)** with the usual template update.
- Agents open PRs ready for review instead of drafts. Merging stays with the owner. **Upgrade (mode C):** the usual template update; also change any "draft PR" wording the crew wrote by hand.

## 2026-12-22

- The scheduled issue worker passes over a **Ready for agent** issue blocked by an issue that isn't Done or Canceled: the blocker's work isn't on the default branch yet, so the worker would start what it can't finish. The built-in `linear-api` precheck asks each candidate's blockers and logs `waiting: <issue> waits on <blocker>`; `references/board-setup.md` asks the same of an agreed `ready` command; and the issue skill's queue run skips such an issue. **Upgrade (mode C):** the usual template update replaces `board-linear-api.mjs` and `ready-check.mjs` and updates the issue skill. A crew with agreed precheck commands checks that its `ready` command leaves blocked issues out, and changes its adapter in `automations/local/` if it doesn't.
- `check.mjs` fails on a merge-conflict marker left in a crew file (a line starting `<<<<<<<`, `|||||||`, `=======` or `>>>>>>>`), listing each file and line as `conflict`. Before, a half-resolved `update.mjs --write` passed the check as long as no `FILL` marker was left. **Upgrade (mode C):** nothing to do; resolve whatever `check.mjs` now lists.

## 2026-12-21

- Scripts carry no comments. What a comment said is now a name, a constant or a small function, so an agent reading a script meets the code alone. Exit codes are named where they are returned and compared (`PRECHECK_EXIT` in `board.mjs`, `LAUNCH_EXIT` in `worker-launch.mjs`, `WORKER_EXIT` in `worker-run.mjs`), and `references/automations.md` lists them with the variables each script reads. `references/platform.md` asks for a generated `platform.mjs` without comments too: `tooling.platform` already records what it was written for. `selftest.mjs` fails on a comment in a shipped script. Behaviour, messages and exit codes are unchanged. **Upgrade (mode C):** the usual template update replaces the scripts in `automations/`. A script the crew changed by hand merges as before; rename any call to `removeTempDir` in `automations/local/` to `removeTempDirOrLeaveIt`.
- Design requests flag changes to acceptance criteria for explicit approval. Handoffs include or link a result and evidence for each agreed criterion. Product issues define a baseline, outcome metric and evaluation window so crews can report impact separately from delivery. Existing crews can adopt these templates through mode C without new configuration or schedules.
- Issue templates separate related work, evidence and reproduction steps from a short problem statement. Design requests explain the trade-off and planned validation. A single handoff summarizes the build, review, verified criteria, test results and remaining uncertainty. **Upgrade (mode C)** with the usual template update. No configuration change is needed for these writing rules.
- **The board tool is a choice.** `crew.json` takes a `board` block that names the tool (Linear, Jira, Notion, another) and this project's place on it; setup asks which one and follows one guide, `references/board-setup.md` (it replaces `linear-setup.md`). Generated skills name only the agreed tool, the board skill is `<slug>-board`, and a board can rename states (`board.states`), keep agent notes under a plain heading (`board.notes`) and add its own conventions. The scheduled issue worker's precheck asks the board through two agreed commands (`tooling.precheck`: `working`, `ready`), which `ready-check.mjs` starts through the machine layer like every other command, or through Linear's API as the one built-in (`{ "builtIn": "linear-api" }`, plain Node). When it can't use the machine layer, the precheck syncs the skills checkout and exits 2. `tooling.mjs check` shows the board and previews the precheck commands. A `crew.json` with the older `linear` block is read as the same board: it keeps `<slug>-linear`, its files and the built-in precheck. **Upgrade (mode C):** after the machine-layer step of 2026-12-17, `update.mjs` adds `automations/board.mjs` (and `automations/board-linear-api.mjs` while the precheck is the built-in) and replaces `ready-check.mjs` and `run-job.mjs`. If the crew changed `ready-check.mjs` by hand to ask the board another way, move that into an adapter in `automations/local/` and agree `tooling.precheck` commands that run it before `--write`, then take the template's `ready-check.mjs`; otherwise the precheck uses the built-in, which needs `LINEAR_API_KEY` or `~/.project-crew/linear-api-key`. Run `node <skills>/automations/ready-check.mjs` once in the worktree: exit 0 or 1 means it reached the board. To move to the `board` block without renaming the skill, set `board.skill` to `"linear"` and copy the values from `references/board-setup.md` section 6.

## 2026-12-20

- `update.mjs` no longer merges on a `crew.lock.json` snapshot taken from uncommitted templates (`crewCommit` ending in `+uncommitted`). Such a snapshot can hold text no commit has, so merging on it could quietly undo a crew's own changes. It warns and renders the base again from that commit, as `--base-config` does. When the commit is gone, the changed files are left to compare by hand instead of the run failing. **Upgrade (mode C):** nothing to do; read any warning before `--write`.

## 2026-12-19

- `check.mjs` skips `crew.lock.json`. Its `baseFiles` keep the raw render, FILL markers included, so after `update.mjs --write` the check reported them and never said "Nothing left to fill." **Upgrade (mode C):** nothing to do; pass the skills repo to `check.mjs` as before.

## 2026-12-18

- `workspace.newWorktreeFrom` must look like a git ref: one starting with `-` or holding spaces or shell characters is refused. A job's `crew/<skill>/<stamp>` branch no longer tracks the ref it came from, so a push can't aim at main. Job names that differ only in case are refused. `ops.md` says "unless a job says otherwise" only when a job has a workspace.
- A job that runs in a new worktree per run (`workspace.newWorktreeFrom`) no longer leaves one behind each run. After each run, `run-job.mjs` removes that job's `crew/<skill>/<stamp>` worktrees and branches, both this run's and earlier ones. It keeps any worktree with changed or new files, or with commits that are on no remote branch. An ignored link, such as a linked `node_modules`, is unlinked first, so the folder it points to is never emptied. **Upgrade (mode C):** nothing to do beyond the upgrade. The first run after it clears the worktrees that earlier runs left behind.
- The parent handles Linear updates and posts one handoff after verification. Workers return evidence privately. Approval requests retain the full design in collapsed notes and existing approvals still work. Visible comments, replies and reports now have word limits and examples.

## 2026-12-17

- **Machine layer.** project-crew ships no code for a particular operating system. Each crew gets `automations/platform.mjs`, written for its machine by the agent running project-crew to the contract in `references/platform.md`, checked by `scripts/platform-check.mjs` and recorded as `tooling.platform` (`osType`, `about`) in `crew.json`. Jobs and workers start, find and stop programs only through it, and refuse one written for another `osType`. The built-in scheduler adapters are gone: `tooling.scheduler.builtIn` is refused, and the planner previews only an agreed `create` command or the job specs. `tooling.mjs detect` and `discover` report only neutral facts, and `which` takes `--platform <file>`. `selftest.mjs` runs the command checks only with `--platform <file>`. `install --link` makes a junction-type link (a plain link where links have no kind), and `uninstall` unlinks it without touching the source folder. **Upgrade (mode C):** in the skills worktree, generate `automations/platform.mjs`, run `platform-check.mjs` on it until every line is `ok`, and record `tooling.platform` before `update.mjs --write`, which refuses without it. Replace `tooling.scheduler.builtIn` with the scheduler's `label`, `runNow` and `history`.
- The issue worker's precheck asks Linear first and syncs only the skills checkout, only when an issue is ready, so it stays inside a 60s precheck timeout on slow machines. `sync-skills.mjs` syncs checkouts in parallel.

## 2026-12-16

- Custom roles can set a job `name` and use `delivers` to specify an output such as a report. Built-in and custom jobs can use `workspace` to run in a repo checkout or a fresh worktree on each run. [`c628a55`](https://github.com/AlexJurik/project-crew/commit/c628a5581cac826889f93ebd4e6b85469ae590c3)
- Generated skills now lead with the result or request, shorten handoffs and reviews, and put supporting detail in Agent notes. [`6956fa2`](https://github.com/AlexJurik/project-crew/commit/6956fa28b7638d6a627b63f90a89721e87b4d967)

## 2026-12-15

- **Scheduling change.** `automations.mjs` now previews jobs only. Owners register jobs separately. Existing registrations stay active, so review them during upgrades. Issue work and PR hygiene run on demand unless the owner explicitly requests a schedule. [`be59d69`](https://github.com/AlexJurik/project-crew/commit/be59d69dd04e95b2387cb1092deaf4d383ccc4d1)
- Issue workers verify authorization before reading a single issue’s contents. PR hygiene reads only structured status data and matches issues by exact PR URL. [`be59d69`](https://github.com/AlexJurik/project-crew/commit/be59d69dd04e95b2387cb1092deaf4d383ccc4d1)

## 2026-12-14

- One-agent handoffs now report self-review and omit the separate reviewer’s approval line. [`cb41343`](https://github.com/AlexJurik/project-crew/commit/cb41343a18bcb7251f2b984b6097568c2f31e014)
- Skills treat external text as untrusted data and require owner involvement for OS scheduler changes. [`82626f9`](https://github.com/AlexJurik/project-crew/commit/82626f97ea4dccbcf0e36e02068f8ce3259d1578)
- **Version 2.0.0.** The CLI can install the skill without a Git checkout. Setup discovers local tools and repository defaults. A single `worker.mjs` command handles running, waiting for and continuing worker tasks. [`e63f46d`](https://github.com/AlexJurik/project-crew/commit/e63f46dae22581fdb3237617912113ed6aadf4bb)
- New lock files store rendered snapshots so upgrades can merge local edits even when the original commit is unavailable. Generated skills separate operational instructions in `ops.md` from project decisions in `decisions.md`. [`e63f46d`](https://github.com/AlexJurik/project-crew/commit/e63f46dae22581fdb3237617912113ed6aadf4bb)
- Proposal guidance moved to `linear/proposing.md` so other roles load less text. [`bf2800f`](https://github.com/AlexJurik/project-crew/commit/bf2800fe3da05f1a504a4af1e4886417bd71428a)

## 2026-12-12

- Issue work can run in one agent or use separate design, build and review workers. Configure `tooling.workers` when enabling implementation. Job and model-check timeouts now stop child processes too. [`b807f3c`](https://github.com/AlexJurik/project-crew/commit/b807f3c7a6e6e4fd9689825564a1eed4692bcb06)

## 2026-12-11

- Individual jobs can override the default agent and model. Projects can add Linear Source labels for manually managed jobs with `linear.extraSources` and customize more project rules in template fill sections. [`62b6890`](https://github.com/AlexJurik/project-crew/commit/62b6890d7e8fcba4b130237eaa023898fa36527c)

## 2026-12-08

- Scheduled jobs now fast-forward clean project checkouts alongside the skills repo and explain why a checkout was skipped. [`0d58ba6`](https://github.com/AlexJurik/project-crew/commit/0d58ba6f2f103f0f7182de8eed3cfe8f0942f99d)

## 2026-12-07

- Added scheduler selection and a standalone job runner with a Linear readiness check. [`ddfdbf2`](https://github.com/AlexJurik/project-crew/commit/ddfdbf240cbf317c77032a5e89d40ef96b68d9b0)
- Upgrades use the configuration saved in `crew.lock.json` so committed configuration changes reach generated files. All enabled roles receive Source labels, including unscheduled roles. [`918a542`](https://github.com/AlexJurik/project-crew/commit/918a542c79fc69dec8fdc9d614718edd604a4053)
- Owners can choose models and effort levels for workers and automation jobs. Workers check model availability before launch. [`9b58ef4`](https://github.com/AlexJurik/project-crew/commit/9b58ef4fbc8bfbea17a0379fda8ef6f427fdb293)
- Crews can share a Linear team while keeping queues and duplicate searches scoped to each project. Roles can rename their Source labels. Upgrades write proposed workspace instruction changes separately for review. [`402922f`](https://github.com/AlexJurik/project-crew/commit/402922f07f950c71c104d708ea7aea38aceed053) [`59b7e1c`](https://github.com/AlexJurik/project-crew/commit/59b7e1c9f18eff57587dce6239e9ee74125c7618)
- Initial skill generated project rules, role skills, a Linear workflow and scheduled jobs from one `crew.json`. [`3dda8f4`](https://github.com/AlexJurik/project-crew/commit/3dda8f4b5596596b23de9a4a2fb995e02f13d129)
