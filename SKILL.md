---
name: project-crew
description: Sets up and maintains an agent crew for any software project. It learns the project, asks which agents it should have (implementation, product owner, scaling, marketing, sales, daily digest, PR hygiene, custom roles), then creates the project's own skill set, its Linear board setup and its scheduled jobs, with the tools the user confirms for this machine (scheduler, agents, how workers run). Every crew has the same structure; a parent skill with routing and rules, a Linear skill that coordinates all work, an issue worker (one agent or four eyes), roles that only propose, and automations. Use when the user wants agents, skills or a crew set up for a project, wants a role added or removed, wants a project's skills brought up to newer templates, or asks whether a crew is healthy.
---

# Project crew

A **crew** is a set of skills and scheduled jobs that lets agents work on one project together, coordinated through one Linear board, with one person (the **owner**) approving what gets built. This skill makes a crew for a project and keeps it current. It holds no project facts: those go in the project's `crew.json`, and the prose that depends on the project goes into FILL sections that you write.

## What a crew looks like

```
<root>/AGENTS.md (+ agreed)    every session: load <slug>, log on Linear, the never-rules; any other instruction file the owner agreed
<root>/skills/                  the project's skills repo (git, always on main)
├─ crew.json                    the project's facts, roles and tooling (agreed with the owner): the one input
├─ crew.lock.json               the templates (project-crew commit) and the crew.json it was last rendered from
├─ <slug>/SKILL.md              parent: routing table, logging on Linear, the rules, scheduled runs
├─ <slug>/reference.md          facts that change: repos, data access, IDs, quirks
├─ <slug>-linear                the board: states, labels, issue template, "Proposing work"
├─ <slug>-issue, -design, -build, -review     implementation: the issue worker (one agent or four eyes)
├─ <slug>-pr-hygiene            daily open-PR check
├─ <slug>-product-owner, -scaling, -marketing, -sales, -daily-digest    roles that propose
├─ <slug>-<custom>              roles the owner describes
└─ automations/                 run-job.mjs (runs a job headless), command-template.mjs (runs the agreed commands),
                                sync-skills.mjs (every job runs it first); with the issue worker also ready-check.mjs (its
                                precheck) and, with four eyes, worker-launch.mjs (checks a worker's model) and worker-run.mjs;
                                local/ holds adapters written with the owner, which project-crew never touches
Scheduled jobs                  one per scheduled role, in the scheduler the owner agreed (tooling.scheduler); each prompt only points at its skill
Linear                          the crew's own project in the one team all crews share; labels, board guide
```

The roles and their defaults are in [references/roles.md](references/roles.md). The flow every crew shares: agents log work on the board; proposing roles file ideas into **Triage** and questions into **Needs decision**; the owner moves what they approve to **Ready for agent**; the issue worker builds it into draft PRs; the owner merges.

## Rules for this skill

1. **Show the plan before anything leaves this machine or changes shared setup**: Linear labels and documents, a GitHub repo, scheduled jobs (in any scheduler), skill links in the user's home folder, a workspace `AGENTS.md`. One confirmed plan covers what it lists; anything not listed needs its own yes.
2. **Never overwrite.** `render.mjs` skips files that exist. Once a project's skills repo exists, change it the way its rule 3.8 says: a worktree, a branch, a draft PR.
3. **Templates hold no project facts.** A fact goes in `crew.json`; project prose goes in a FILL section. If a template needs changing for every project, change it in this repo (a branch and a PR if it has a remote) and bring projects up to date with mode C.
4. **One Linear team for all crews; one project per crew. Never create a team** or ask the owner to: extra teams need a paid Linear plan. The crew's skills and scripts work only with issues in its own project.
5. **The owner confirms the tooling.** Which scheduler runs the jobs, how workers start, each agent's command, model and effort, the browser, the way to Linear, the skill folders and the instruction files are this owner's choice on this machine, written to `crew.json` → `tooling` ([references/config.md](references/config.md), "Tooling"). Propose from what you found; never assume, even when only one option was found; write only what the owner confirmed. Never fill in an agent, command or model from memory, and never leave a choice to an agent's default without saying so ([references/interview.md](references/interview.md), "Picking models").
6. **Scripts need Node 18+.** Run them from this skill's folder: `node <this skill>/scripts/<script>.mjs`.

## Pick the mode

| The user wants | Mode |
|---|---|
| A crew for a project that has none | A. Set up |
| A role added, removed or changed (schedule, settings, the agent or model a worker runs on), or the tooling changed | B. Change roles |
| A project brought up to newer templates | C. Upgrade |
| To know whether a crew still works | D. Audit |

## A. Set up a crew

### A1. Discover (read-only)

Learn what you can before asking. Read:

- The workspace root: its folders, which are git repos (`git -C <dir> remote -v`), and any `AGENTS.md`, other agent instruction files or skills already there.
- Each repo: `README`, `AGENTS.md`, the package manifest and its scripts (test, typecheck, dev), deploy config (`wrangler.*`, `vercel.json`, `fly.toml`, Dockerfile, CI workflows), migrations, and what the site says the product is.
- Other crews: workspace folders next to this one holding `skills/crew.json`. Their `linear.team` is the shared team.
- Tools you can reach: Linear (`list_teams`, `list_projects` in the shared team), `gh auth status`, and MCP servers for analytics, SEO, payments or error tracking.
- **The machine and its tools** (section "Tooling" below): `node scripts/tooling.mjs detect`, the app or tool you are running in, the agent commands you can see, and other crews' `tooling`.

Draft `crew.json` in your scratch folder from [templates/crew.example.json](templates/crew.example.json); [references/config.md](references/config.md) explains every field.

### A2. Interview

Ask only what discovery didn't answer, in the rounds of [references/interview.md](references/interview.md): basics, then the tooling (section "Tooling" below) and which agents to create, then each role's details, then rules and facts. Show what you found and ask the user to correct it rather than asking from scratch.

### Tooling

project-crew names no tool. Everything tool-specific is agreed with the owner and written to `crew.json` → `tooling`; the crew's own files are rendered from it.

1. **Find.** `node scripts/tooling.mjs detect` prints the OS, architecture, shell, time zone, Node version and which operating-system schedulers exist. Say which app or tool you are running in (you know your own session) and which agent commands you can see on this machine. `node scripts/tooling.mjs which <name> …` gives each candidate's full path and version. Look at other crews' `tooling` too: one setup for all the owner's crews is easier to watch.
2. **Ask the owner which tools this crew uses**, one row each: the scheduler; how four-eyes workers start (`run`, `background` or `none`); each agent's headless command, how it takes a model and an effort, and how it lists its models; the browser for screenshots; how agents reach Linear; the skill folders the agents read; the instruction files they load. Propose from what you found; never assume, even when only one option was found.
3. **Work out each command with the owner** from the tool's own `--help`, as a template ([references/config.md](references/config.md), "Tooling"). Where a runner's commands don't fit the worker contract, write a small adapter with the owner in the crew's `automations/local/`.
4. **Check** with `node scripts/tooling.mjs check <crew.json>`: one short run per agent, and every other template expanded. Then write only what the owner confirmed.

### A3. Plan and confirm

Show one plan: the skills to create, the `crew.json` (the tooling row by row, the agent and model for each worker and the jobs), the Linear changes (the project to create in the shared team, labels to create, states the owner must add by hand), the scheduled jobs (which scheduler, which agent and model, how unattended runs get their permissions, created switched off), the skill links, the workspace `AGENTS.md`, and the GitHub repo if wanted. Ask once: go, or what to change.

### A4. Create the skills repo

1. `git init -b main` at `skillsRepo.path` (or use the existing repo; then work on a branch). Write `crew.json` there.
2. `node scripts/render.mjs <skills repo>/crew.json`. It writes the skills, the workspace files (skipped when they exist: merge those by hand) and `crew.lock.json`.
3. Write every FILL section from discovery and the interview. Where a role needs numbers, write its query file next to its skill (for example `<slug>-product-owner/product-metrics.sql`) and run it once, read-only, if you have access; say so if you don't. A FILL that doesn't apply: delete the marker.
4. `node scripts/check.mjs <skills repo> <root>/AGENTS.md` until it prints "Nothing left to fill."
5. Read each skill once as the agent that will load it: can it start work from the skill alone?
6. Commit: `Set up the <name> crew with project-crew`. GitHub (only if planned): `gh repo create <owner>/<name> --private --source <skills repo> --push`.

### A5. Linear

Follow [references/linear-setup.md](references/linear-setup.md): find the shared team, create the crew's project in it, check the states, create the missing labels, write the board guide, and log the setup as the project's first issue.

### A6. Install

Follow [references/install.md](references/install.md): link each skill folder into the skill folders in `tooling.skillDirs`, and check that a new session in the workspace loads the parent skill.

### A7. Automations

Follow [references/automations.md](references/automations.md) for the scheduler in `tooling.scheduler`: `node scripts/automations.mjs <crew.json>` shows the jobs; `--apply` creates them switched off in cron or Task Scheduler, or through the agreed `create` command. Otherwise set each job up by hand from the printed spec (`--json`). Offer one test run per job (each costs an agent run); switch on only what the owner says.

### A8. Hand over

Tell the owner: what was created (skills, labels, scheduled jobs, where they run and whether they are on), the board link, what you couldn't do (a state to add by hand, a login, a tool that needs connecting) and the first step for them, usually "move the setup issue's follow-ups to Ready for agent" or "switch on the jobs". Open questions go on the new board as **Needs decision** issues.

## B. Change roles

1. Make a worktree of the project's skills repo on a new branch (its rule 3.3).
2. **Confirm the tooling first**: `node scripts/tooling.mjs detect` and `check <crew.json>`, then show the current `tooling` row by row and ask the owner to confirm or change each one (section "Tooling" in A2). A `crew.json` without `tooling` (made before it existed) needs it agreed before anything else: `update.mjs` refuses until then and lists the fields project-crew no longer reads, whose values move into `tooling` with the owner.
3. Edit `crew.json` there: enable or disable a role, change a schedule, add a custom role, change `agents` or `tooling`. Ask the user what a new role should look at ([references/interview.md](references/interview.md), round 3). A new model: ask as "Picking models" says, then `node scripts/models.mjs <crew.json>`.
4. `node scripts/update.mjs <worktree>`: it lists what changes. Then `--write`. It merges the role into the parent's routing table, the labels, the reference and the README while keeping hand-written text, and writes new skill files. It merges against the `crew.json` recorded in `crew.lock.json`, so committing `crew.json` first is fine. A lock without a `crew` field (rendered before that field existed) falls back to `HEAD:crew.json`: then run `update.mjs` before committing the `crew.json` change, or pass `--base-config <the old crew.json>`.
5. Write the new skills' FILL sections; resolve any conflict markers; `check.mjs`.
6. Removed role or file: `update.mjs` lists what is no longer rendered; `git rm` it after the user confirms. Its scheduled job: tell the owner, or remove it with their yes ([references/automations.md](references/automations.md), "Change, move or remove a job").
7. Draft PR in the skills repo. After it merges: `scripts/automations.mjs <live crew.json> --apply` for new jobs (or set them up by hand), changed schedules and a moved scheduler as in [references/automations.md](references/automations.md), and the Linear labels for new Sources. Jobs that call `run-job.mjs` read the agent and model from `crew.json` at every run; a job made in a scheduler that starts the agent itself keeps what it was made with, so change it there with the owner's yes.

## C. Upgrade to newer templates

1. Worktree and branch as in B. `crew.lock.json` names the project-crew commit the project was rendered from; `git -C <this skill> log --oneline <that commit>..HEAD -- templates scripts` shows what changed since.
2. Confirm the tooling with the owner, row by row, as in B step 2. A `crew.json` without `tooling` can't be upgraded until it is agreed.
3. `node scripts/update.mjs <worktree>` then `--write`. Resolve conflicts: keep the project's own text, take the template's structure.
4. `check.mjs`, then a draft PR that lists the template changes it brings.

## D. Audit

Report, don't fix (each fix is mode B or C, or a step for the owner):

- The live skills checkout and the project's checkouts are on a clean `main` and up to date (`node <skills>/automations/sync-skills.mjs`; it fast-forwards a clean `main` as it checks, which is the one change the audit makes, and what every job does anyway).
- `check.mjs` on the skills repo is clean; `update.mjs` without `--write` shows nothing but "unchanged" (otherwise the project is behind its templates or `crew.json`). With a lock that has no `crew` field, this only compares against `HEAD:crew.json`: say so in the report.
- `crew.json` has `tooling`, and `node scripts/tooling.mjs check <crew.json>` passes: each agent runs, every template expands, nothing is left to agree. A crew without `tooling`: report it, and offer to agree it with the owner (mode B).
- Every skill folder is linked in each folder of `tooling.skillDirs` ([references/install.md](references/install.md)).
- `node scripts/models.mjs <crew.json>` prints `ok` for every agent: each command is found and its model and effort still work. "No model chosen" or a missing model: offer mode B.
- Every job in `crew.json` exists in the agreed scheduler, with the same schedule (`node scripts/automations.mjs <crew.json>` without `--apply` changes nothing and lists the jobs that exist), and its last runs succeeded (`scheduler.history` in the reference: the logs in `~/.project-crew/logs/<slug>/`, or the scheduler's own history); no job for a disabled role, and none left behind in a scheduler the crew moved away from.
- `linear.team` is the team the other crews use, and `linear.project` exists in it. A crew with a team of its own: tell the owner, and offer the move in [references/linear-setup.md](references/linear-setup.md), "A crew that already has its own team".
- Linear has every state and label the crew uses; no open issue in the project has had `agent-working` for more than a day.
