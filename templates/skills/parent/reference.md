# {{project.name}} reference

Runtime facts kept in one place. Setup, schedules, and tooling templates live in [ops.md](ops.md); owner decisions live in [decisions.md](decisions.md).

## Product
- **What:** {{project.summary}}
- **Customers:** {{project.customers}}.
- **Goal:** {{project.goal}}
- **Markets & languages:** {{project.markets}}. Languages: {{project.languages}}.
<!-- FILL: plans and prices, the main features, and where the product's own words live (site copy, glossary). Keep it to what an agent must look up. -->

## Repos (`{{paths.root}}`)

| Folder | Remote | Default branch | What | Linear Area |
|---|---|---|---|---|
{{#each repos}}
| `{{.folder}}` | {{.github}} | `{{.defaultBranch}}` | {{.what}} | `{{.area}}` |
{{/each}}
| `{{skillsRepo.folder}}` | {{#if skillsRepo.github}}{{skillsRepo.github}}{{else}}none yet{{/if}} | `main` | Skills & automations | `skills` |
| `{{worktreesFolder}}` | none | — | Agent git worktrees | — |

<!-- FILL: other folders under the root an agent may meet (local-only folders with no remote, a root that is not a repo), or delete this comment. -->

## Local preview
<!-- FILL: how to run each repo locally (commands, ports, env files a new worktree lacks, test accounts or demo modes), and how to stop a server you started without touching processes other sessions run (by its own PID, never by name). -->

## Read-only data sources
<!-- FILL: each source with how to reach it read-only: production database (command, read-only user), analytics (tool and project id, what it covers and since when), SEO tool, payments dashboard. Say what each does NOT cover. -->

## Linear & tools
- **Linear:** Workspace {{linear.workspace}}, {{#if linear.sharedTeam}}shared {{/if}}team `{{linear.team}}`, project `{{linear.project}}`{{#if linear.projectUrl}} ({{linear.projectUrl}}){{/if}}. Board guide: "How this board works". Branches with the issue ID auto-link PRs.
- **Browser:** {{tooling.browser}}.
- **Git host CLI:** `{{tooling.gitHost}}`.

## Known quirks
<!-- FILL: checks that always fail on branches, tools that misbehave on this OS, anything that cost an agent time once. Empty is fine at the start: write "None yet." -->
