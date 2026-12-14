# project-crew

Turn any established software project into a human-in-the-loop **software factory** using whatever coding agents, schedulers, and tools are already on your machine.

**Agent-agnostic by design:** `project-crew` hardcodes no specific coding agent, model, or scheduler. During setup, it discovers the tools on your device, asks which ones you prefer, and generates a tailored, self-contained skill repo for your project.

---

## What It Sets Up

```text
<your-project>/
├─ AGENTS.md (+ your agent's instruction files)   Loaded in every session
└─ skills/                                        Private git repo on default branch
   ├─ crew.json                                   Single config: repos, roles, tooling, models
   ├─ crew.lock.json                              Template snapshot for conflict-free upgrades
   ├─ <slug>/                                     Parent skill: rules, routing, reference.md, ops.md, decisions.md
   ├─ <slug>-linear/                              Board workflow + proposing.md (loaded only by strategists)
   ├─ <slug>-<role>/                              Built-in roles you pick (issue worker, PR hygiene, PO, scaling, ...)
   ├─ <slug>-<custom>/                            Any custom agents you invent
   └─ automations/                                Headless runners, git sync, precheck, unified worker.mjs
```

**The factory loop:** Strategist/specialist agents inspect your real metrics, code, and market → file high-conviction ideas in **Triage** → you approve by moving an issue to **Ready for agent** → the **issue worker** designs, builds, tests, and opens a **draft PR** → you review and merge.

---

## Quick Start (Works With Any Coding Agent)

### 1. Clone and link `project-crew`
Requires **Node.js 18+** and **Git**. Clone this repo anywhere (e.g. `~/project-crew` or `C:\Projects\project-crew`), then link it into your coding agent's skills directory:

**macOS / Linux:**
```bash
git clone https://github.com/AlexJurik/project-crew.git ~/project-crew
ln -s ~/project-crew "<your-agent-skills-dir>/project-crew"
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/AlexJurik/project-crew.git C:\Projects\project-crew
New-Item -ItemType Junction -Path "<your-agent-skills-dir>\project-crew" -Target "C:\Projects\project-crew"
```

### 2. Run it from your project folder
Open **any** coding agent inside your project workspace and ask in plain English:

- **Set up a new factory:** `"Use project-crew to set up a software factory for this project."`
- **Add any custom agent:** `"Use project-crew to add a custom QA Scout / Support Triage / Docs Keeper agent."`
- **Change roles, schedules, or models:** `"Use project-crew to update roles or models for this project."`
- **Upgrade templates:** `"Use project-crew to upgrade this project's skills to the latest templates."`
- **Health audit:** `"Use project-crew to audit this project's crew."`

The agent runs `node scripts/tooling.mjs discover <workspace>`, inspects your repos/CI/stack/device tools, presents **one confirmation table** (never assuming your preferences), and builds the factory once you approve.

---

## Built-In & Unlimited Custom Agents

Start with only the roles you will actually read, or **define any custom agent you want** (`custom[]` in `crew.json`):

- **Built-in roles (optional):** `implementation` (one-agent or four-eyes design/build/review), `prHygiene`, `productOwner`, `scaling`, `marketing`, `sales`, `dailyDigest`.
- **Custom agents (unlimited):** Create any specialist—proposing-only (`proposesOnly: true`) or autonomous execution (`proposesOnly: false`), scheduled on any cron/RRULE or run on demand, with its own model override. Examples: *Support Triage*, *Docs & Changelog Keeper*, *Security Auditor*, *Release Coordinator*, *QA Regression Scout*, *Localization Editor*.

---

## Repository Structure & Contributing

```text
SKILL.md                 Meta-skill router (Modes A Set up, B Change, C Upgrade, D Audit)
references/              setup.md, config.md, automations.md, linear-setup.md, install.md
templates/               Skill templates, crew.example.json, workspace AGENTS.md, automations/
scripts/                 discover/check (tooling.mjs), render.mjs, update.mjs, automations.mjs,
                         models.mjs, check.mjs, neutral.mjs, selftest.mjs
```

After changing any template or script, run:
```bash
node scripts/selftest.mjs
```
It runs end-to-end render, 3-way merge upgrade, schedule conversion, worker execution, and `neutral.mjs` (ensuring no vendor agent, runner, or model names leak into `project-crew`).
