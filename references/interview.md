# Interview

Ask with `AskUserQuestion` (at most 4 questions a call, 2–4 options each; "Other" is always added for free text). Lead with what discovery found and let the user correct it. Never ask what you can read. Put your recommendation first and mark it "(Recommended)". Each round fills `crew.json` fields; write them as you go.

## Round 1: the basics

Confirm or ask:

| Question | Fills |
|---|---|
| What the product is, in one sentence, and who pays for it | `project.summary`, `project.customers` |
| The goal for the next few months ("the first 20 paying shops", "1,000 weekly users") | `project.goal` |
| Markets and languages | `project.markets`, `project.languages` |
| The owner's first name (shown in skills as the person who decides) and time zone | `owner.name`, `project.timezone` |
| Short name for skills (`slug`), and where the skills repo goes (default `<root>/skills`) | `project.slug`, `skillsRepo.path` |
| Linear: confirm the shared team (from other crews, or the only team) and the project name for this product. Never offer a new team ([linear-setup.md](linear-setup.md)) | `linear.*` |

The skills repo on GitHub is a separate yes (`skillsRepo.github`), private by default.

## Round 2: which agents

Two multi-select questions in one call:

1. **"Which agents should build and look after the code?"**: Issue worker (builds approved issues into draft PRs), PR hygiene (daily check of open PRs), Scaling & architecture (weekly review of performance, cost and code). Recommend the first two.
2. **"Which agents should look after the product and the business?"**: Product owner (weekly product review), Marketing (search, content, social), Sales (funnel, leads, outreach), Daily digest (yesterday's numbers). Recommend from [roles.md](roles.md), "Choosing".

Then, when any chosen role is scheduled, one call about where the jobs run (see [automations.md](automations.md), "Pick the harness"):

3. **"Where should the scheduled jobs run?"**: offer what `automations.mjs --detect` found and what other crews use, recommended first. Options: Orca, Windows Task Scheduler (Windows) or cron (macOS, Linux), Another scheduler (they name it: Claude Code cloud tasks, GitHub Actions, the Codex app…), No schedule (run roles by hand). Fills `scheduler.harness`, `scheduler.label`.
4. **"Which agent runs them?"**: the agent CLIs detected (`claude`, `codex`), and its model as "Picking models" below says (without Orca, the model ids the agent's own CLI accepts). Fills `agents.automation`.
5. Not Orca: **"How do unattended runs get their permissions?"**: an allow list in the project's agent settings (recommended), or a permission flag in the command. Fills `scheduler.command`. For the issue worker, also say that the precheck needs a Linear API key on this machine, set by the owner.

Anything typed under "Other" becomes a custom role: ask for its purpose in one sentence, whether it only proposes or also does the work, and how often it runs.

## Round 3: each role's details

Only for chosen roles, only what you couldn't find. Batch up to 4 per call.

| Role | Ask |
|---|---|
| implementation | The agent and model for design, build and review ("Picking models" below). Working hours for the issue worker. Is four eyes wanted for large issues, and how its workers run (`roles.implementation.workers`): Orca workers (recommended with Orca), headless CLI runs (recommended without Orca; then how they get permissions, [automations.md](automations.md), "Without Orca"), or one-agent mode only (recommended for a scheduler that starts the agent itself). The browser tool agents take screenshots with (`tools.browser`), unless Orca's is used |
| productOwner | Where usage numbers come from (database, analytics), where feedback arrives, the main competitors |
| scaling | Hosting and database, where metrics and bills are, known pain (slow pages, limits close) |
| marketing | SEO tool and Search Console access, analytics, the site's repo, paid tool budget per run |
| sales | Where sign-ups and payments are recorded, outreach rules or no-gos per market, current offers |
| dailyDigest | Which numbers matter every morning, where they come from, the admin link |
| any scheduled role | Day and time if the default doesn't fit. The agent and model the jobs run on (`agents.automation`, "Picking models") |

## Picking models

Never write an agent or model id from memory: offer only what this machine's Orca can run. `node <this skill>/scripts/models.mjs` lists the installed agents, each one's models (the default marked) and the effort levels each model takes. No Orca: agent CLIs can't list their models. `models.mjs` says which CLIs are installed; ask the owner for the model ids their CLI accepts (or leave a model out, and say in the plan that the agent's default runs), and `models.mjs <crew.json>` checks each pick with one short run.

One `AskUserQuestion` call, one question per choice: design, build, review, and (when a role is scheduled) the scheduled jobs. Each question has 2 to 4 options from that list, the agent, model and effort together ("Codex, gpt-6.2-sol, xhigh"), with your recommendation first:

- **Build and design**: the strongest model of the agent that writes the code, at high effort.
- **Review**: a different agent than build, when two are installed, so the review is independent; its strongest model, at the highest effort below the extreme ones (`xhigh` over `max`).
- **Scheduled jobs**: the build agent's strongest model at high effort; a cheaper one is fine for daily jobs that only read and summarise. Say what a run costs when the owner asks.

An answer under "Other" must match an id in the list (without Orca: pass the check below); if it doesn't, show the closest ones and ask again. Write the picks to `agents` in `crew.json`, then `node <this skill>/scripts/models.mjs <crew.json>` must print `ok` for each.

## Round 4: rules and facts

| Question | Fills |
|---|---|
| What must agents never get wrong about the product (platforms it doesn't support, words to avoid, brand rules)? | parent rule 3.7 |
| Commands only the owner runs (deploy, production migration, billing) | parent rule 3.5 |
| Languages other than English: who writes them and how they are checked | parent rule 3.9+, routing rows |
| Legal limits (data, outreach, claims) | parent rule 3.9+, `-sales` |
| Anything agents did wrong before that a rule would prevent | parent rule 3.9+, reference "Known quirks" |

Stop asking when every chosen role has its inputs or a stated gap. Gaps go in the plan and, after setup, on the board as Needs decision issues.
