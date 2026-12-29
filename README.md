# project-crew

Turn any established software project into a human-in-the-loop **software factory** using whatever coding agents, schedulers, and tools are already on your machine, on the board you already use (Linear, Jira, Notion, or another).

---

## Quick Start (No Git Clone Needed)

Requires **Node.js 18+**. Pick either zero-clone install method:

### Option 1 — Open Agent Skills CLI (recommended)
```bash
npx skills add AlexJurik/project-crew -g
```

### Option 2 — Direct zero-clone `npx` installer (auto-detects your agent skill folders)
```bash
# Directly from GitHub (no npm publish needed):
npx github:AlexJurik/project-crew install

# Or once published to npm:
npx project-crew install
```
Preview detected folders first with `--dry-run`, target a custom folder with `--dir <path>`, or remove with `uninstall`.

### Option 3 — Local checkout (for editing `project-crew` templates)
```bash
git clone https://github.com/AlexJurik/project-crew.git
node project-crew/bin/project-crew.mjs install --link
```

---

## Run It From Any Coding Agent

Open **any** coding agent inside your project workspace and ask in plain English:

- **Set up a new factory:** `"Use project-crew to set up a software factory for this project."`
- **Add any custom agent:** `"Use project-crew to add a custom QA Scout / Support Triage / Docs Keeper agent."`
- **Change roles, schedules, or models:** `"Use project-crew to update roles or models for this project."`
- **Upgrade templates:** `"Use project-crew to upgrade this project's skills to the latest templates."`
- **Health audit:** `"Use project-crew to audit this project's crew."`

The agent discovers your repos, default branches, CI, stack, and local tools, asks which board tool you use, presents **one confirmation table** (never assuming your preferences), and renders a self-contained `skills/` repo once you approve.

---

## See Your Crews

```bash
npx project-crew ui
```

Open the link it prints. The console shows every crew on your machine: its roles and schedules, which jobs your scheduler lists, each skill with a link to its repo, where the skills are linked, and what an upgrade would change. It only reads, and it answers only on your machine. `npx project-crew inventory` prints the same in the terminal ([references/console.md](references/console.md)).

---

## What It Sets Up

```text
<your-project>/
├─ AGENTS.md (+ your agent's instruction files)   Loaded in every session
└─ skills/                                        Private git repo on default branch
   ├─ crew.json                                   Single config: repos, roles, tooling, models
   ├─ crew.lock.json                              Template snapshot for conflict-free upgrades
   ├─ <slug>/                                     Parent skill: rules, routing, reference.md, ops.md, decisions.md, writing.md
   ├─ <slug>-board/                               Board workflow for your board tool + proposing.md (loaded only by strategists)
   ├─ <slug>-<role>/                              Built-in roles you pick (issue worker, PR hygiene, PO, scaling, ...)
   ├─ <slug>-<custom>/                            Any custom agents you invent
   └─ automations/                                Headless runners, git sync, precheck, unified worker.mjs,
                                                  platform.mjs (the machine layer, generated for your machine)
```

**The factory loop:** Proposing agents study your project → file high-conviction ideas in **Triage** → you approve by moving an issue to **Ready for agent** → the **issue worker** designs, builds, tests, and opens a **PR** (a design below High confidence, or one that changes scope, waits for you in **Needs decision** first) → you review and merge.

---

## Built-In & Unlimited Custom Agents

Start with only the roles you will actually read, or **define any custom agent you want** (`custom[]` in `crew.json`):

- **Built-in roles (optional):** `implementation` (one-agent or four-eyes design/build/review) and `prHygiene`, plus starters written for your project at setup: `productOwner`, `scaling`, `marketing`, `sales`, `dailyDigest`. `unslopUi` adds UI rules for agents that build, review or audit screens.
- **Custom agents (unlimited):** Create any specialist—proposing-only (`proposesOnly: true`), delivering (`delivers`: a report or a published draft, with findings to Triage) or autonomous execution (neither), scheduled on any cron/RRULE or run on demand, with its own job name, model override and workspace (a repo, or a fresh worktree of it each run). Examples: *Support Triage*, *Docs & Changelog Keeper*, *Security Auditor*, *Release Coordinator*, *QA Regression Scout*, *Localization Editor*.

---

## CLI & Contributing

See the [changelog](CHANGELOG.md) for changes to the skill, templates and CLI. Add a dated entry for user-facing changes and include any upgrade steps.

```text
package.json             Zero-dependency npm/npx package manifest & bin entry
bin/project-crew.mjs     Zero-clone installer (install/uninstall) & CLI wrapper
SKILL.md                 Meta-skill router (Modes A Set up, B Change, C Upgrade, D Audit)
references/              setup.md, config.md, platform.md, automations.md, board-setup.md, install.md, console.md
templates/               Skill templates, crew.example.json, workspace AGENTS.md, automations/
scripts/                 discover/check (tooling.mjs), render.mjs, update.mjs, automations.mjs,
                         models.mjs, check.mjs, platform-check.mjs, inventory.mjs, ui.mjs,
                         neutral.mjs, selftest.mjs
ui/                      The console's page (index.html, app.js, style.css), no build step
```

Scripts carry no comments. Say it in the code instead (the `clean-code` skill): a name, a constant or a small function for the why, the usage message for the how, and `references/` for a contract another script or an agent relies on. The selftest fails on a comment in `bin/`, `scripts/` or `templates/repo/automations/`.

To ban a name from the shipped tree, run `node scripts/neutral.mjs --hash "<name>"` (one to three words); `--try <word>` says whether a word is caught.

After changing any template or script, run:
```bash
npm test
```
It runs `node scripts/selftest.mjs` end-to-end (package install/uninstall without `.git`, render, 3-way merge upgrade, schedule conversion, the inventory and the console, another board tool and the older `linear` block, the machine-layer guards, and `neutral.mjs` to ensure no vendor agent/runner/model names and no operating system's own commands leak into `project-crew`). The checks that start commands (worker execution, run-job, precheck, model checks) need a machine layer: `node scripts/selftest.mjs --platform <platform.mjs>` (a module written to [references/platform.md](references/platform.md); `node scripts/platform-check.mjs <it>` checks it alone).
