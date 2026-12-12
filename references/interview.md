# Interview

Ask the owner in multiple-choice questions if your tool offers them, otherwise as a numbered list: 2 to 4 options a question, and always room for the owner's own answer. Lead with what discovery found and let the user correct it. Never ask what you can read. Put your recommendation first and mark it "(Recommended)". Each round fills `crew.json` fields; write them as you go.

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

Then the tooling, one row each ([../SKILL.md](../SKILL.md), "Tooling"; [config.md](config.md), "Tooling"). Lead with what `tooling.mjs detect` and `which` found, the tool you run in, and what other crews use; recommend, never assume, and have the owner confirm every row, even when only one option was found:

3. **"Where should the scheduled jobs run?"** (when any chosen role is scheduled): the operating system's scheduler found on this machine, another scheduler the owner names, or no schedule (run roles by hand). Fills `tooling.scheduler` ([automations.md](automations.md), "Agree the scheduler").
4. **"Which agents does this crew run, and with which commands?"**: the agent commands you can see, each worked out with the owner from its own `--help` as a `run` template (how it takes the prompt, a model and an effort, where its final message goes) and, if it has one, the command that lists its models. Fills `tooling.agents`. Then the agent and model for the scheduled jobs, as "Picking models" below says. Fills `agents.automation`.
5. **"How do unattended runs get their permissions?"**: an allow list in the agent's own settings for the root (recommended), or permission arguments in `agents.<role>.args`. For the issue worker, also say that the precheck needs a Linear API key on this machine, set by the owner.
6. **"How do agents reach Linear, take screenshots, find skills and load instructions?"**: fills `tooling.linear`, `tooling.browser`, `tooling.skillDirs` and `tooling.instructionFiles`.

Then `node <this skill>/scripts/tooling.mjs check <crew.json>`, and fix what it reports with the owner.

Anything typed under "Other" becomes a custom role: ask for its purpose in one sentence, whether it only proposes or also does the work, and how often it runs.

## Round 3: each role's details

Only for chosen roles, only what you couldn't find. Batch up to 4 per call.

| Role | Ask |
|---|---|
| implementation | Working hours for the issue worker. Is four eyes wanted for large issues, and how its workers run (`tooling.workers.shape`): `run` (each worker is a run of its agent's command, which `worker-run.mjs` waits for), `background` (the owner's runner starts workers and reports when they are done: agree its `start`, `status` and `send` commands, and whether it wakes the parent), or `none`, one-agent mode (recommended for a scheduler that starts the agent itself). Then the agent and model for design, build and review ("Picking models" below), and how workers get permissions ([automations.md](automations.md), "Four-eyes workers") |
| productOwner | Where usage numbers come from (database, analytics), where feedback arrives, the main competitors |
| scaling | Hosting and database, where metrics and bills are, known pain (slow pages, limits close) |
| marketing | SEO tool and Search Console access, analytics, the site's repo, paid tool budget per run |
| sales | Where sign-ups and payments are recorded, outreach rules or no-gos per market, current offers |
| dailyDigest | Which numbers matter every morning, where they come from, the admin link |
| any scheduled role | Day and time if the default doesn't fit. The agent and model the jobs run on (`agents.automation`, "Picking models") |

## Picking models

Never write an agent or model id from memory: offer only ids this machine's agents take. When an agent has a models command (`tooling.agents.<id>.models`), `node <this skill>/scripts/models.mjs <crew.json> --list <agent>` prints what it lists. Without one, ask the owner for the model ids and effort levels their agent takes (or leave a model out, and say in the plan that the agent's default runs).

Ask the owner one question per choice, all in one go: design, build, review, and (when a role is scheduled) the scheduled jobs. Each question has 2 to 4 options, the agent, model and effort together, with your recommendation first:

- **Build and design**: the strongest model of the agent that writes the code, at high effort.
- **Review**: a different agent than build, when the owner has two, so the review is independent; its strongest model, at the highest effort below the extreme ones.
- **Scheduled jobs**: the build agent's strongest model at high effort; a cheaper one is fine for daily jobs that only read and summarise. Say what a run costs when the owner asks.

An answer under "Other" must be an id the agent takes; if it isn't listed, show the closest ones and ask again. Write the picks to `agents` in `crew.json`, then `node <this skill>/scripts/models.mjs <crew.json>` must print `ok` for each (it checks through the models command, or with one short run).

## Round 4: rules and facts

| Question | Fills |
|---|---|
| What must agents never get wrong about the product (platforms it doesn't support, words to avoid, brand rules)? | parent rule 3.7 |
| Commands only the owner runs (deploy, production migration, billing) | parent rule 3.5 |
| Languages other than English: who writes them and how they are checked | parent rule 3.9+, routing rows |
| Legal limits (data, outreach, claims) | parent rule 3.9+, `-sales` |
| Anything agents did wrong before that a rule would prevent | parent rule 3.9+, reference "Known quirks" |

Stop asking when every chosen role has its inputs or a stated gap. Gaps go in the plan and, after setup, on the board as Needs decision issues.
