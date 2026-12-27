# {{project.name}} reference

Runtime facts kept in one place. Setup, schedules, and tooling templates live in [ops.md](ops.md); owner decisions live in [decisions.md](decisions.md).

## Product
- **What:** {{project.summary}}
- **Who it serves:** {{project.customers}}.
- **Goal:** {{project.goal}}
{{#if project.markets}}
- **Markets:** {{project.markets}}.
{{/if}}
{{#if project.languages}}
- **Languages:** {{project.languages}}.
{{/if}}
<!-- FILL: the main features and where they are described. Keep it to what an agent must look up. -->

## Repos (`{{paths.root}}`)

| Folder | Remote | Default branch | What | {{board.tool}} Area |
|---|---|---|---|---|
{{#each repos}}
| `{{.folder}}` | {{.github}} | `{{.defaultBranch}}` | {{.what}} | `{{.area}}` |
{{/each}}
| `{{skillsRepo.folder}}` | {{#if skillsRepo.github}}{{skillsRepo.github}}{{else}}none yet{{/if}} | `main` | Skills & automations | `skills` |
| `{{worktreesFolder}}` | none | — | Agent git worktrees | — |

<!-- FILL: other folders under the root an agent may meet (local-only folders with no remote, a root that is not a repo), or delete this comment. -->

## Run & verify
<!-- FILL: how to run and check each repo locally (commands, ports, local config a new worktree lacks, test accounts), what proof a change needs (screenshots at which sizes, a device, sample output), how an agent uploads an image so it shows in an issue comment, and how to stop only what you started. -->

## Read-only data sources
<!-- FILL: each source, how to reach it read-only, and what it does NOT cover. "None" is fine. -->

## {{board.tool}} & tools
- **{{board.tool}}:** {{#if board.workspace}}Workspace {{board.workspace}}, {{/if}}{{#if board.team}}{{#if board.shared}}shared {{/if}}team `{{board.team}}`, {{/if}}project `{{board.project}}`{{#if board.url}} ({{board.url}}){{/if}}. Board guide: "How this board works".{{#if board.prLinks}} {{board.prLinks}}{{/if}}
{{#if tooling.browser}}
- **Browser:** {{tooling.browser}}.
{{/if}}
- **Git host CLI:** `{{tooling.gitHost}}`.

## Known quirks
<!-- FILL: checks that always fail on branches, tools that misbehave on this OS, anything that cost an agent time once. Empty is fine at the start: write "None yet." -->
