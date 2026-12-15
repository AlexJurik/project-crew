# crew.json

Single config at `<skills>/crew.json` (example: [../templates/crew.example.json](../templates/crew.example.json)). Scripts read it at runtime; unread fields print warnings.

## Project & role fields

| Field | Req | Meaning |
|---|---|---|
| `crewVersion` | yes | `1` |
| `project.name`, `.slug`, `.root` | yes | Display name, skill prefix (`[a-z0-9-]`), workspace root |
| `project.summary`, `.customers`, `.goal`, `.markets`, `.languages`, `.timezone` | no* | Product context; missing text renders `FILL`; timezone defaults to `UTC` |
| `owner.name` | yes | Decision maker named in skills |
| `skillsRepo.path`, `.github` | path | Live skills checkout path + optional `owner/repo` remote |
| `worktreesDir` | no | Default `<root>/wt` |
| `repos[]` | no | `{ folder, github, what, area, defaultBranch? }` (`defaultBranch` defaults to `"main"`) |
| `linear.team`, `.project` | yes | Team key & project name. Optional: `teamMode` (`"shared-project"` default, or `"dedicated-team"`), `workspace`, `projectUrl`, `extraAreas[]`, `extraSources[]` (`{ name, what }`; Area & Source names may not collide) |
| `agents.{design,build,review,automation}` | as needed | `{ agent, model?, effort?, args? }` (`agent` must exist in `tooling.agents`; `effort` requires `model`; `args` = string array) |
| `roles.<key>` | no | `true` or `{ enabled, schedule?, source?, agent?, maxIssues? }` |
| `custom[]` | no | Unlimited custom agents: `{ slug, title, purpose, schedule?, proposesOnly?, agent? }` |
| `tooling` | yes | Confirmed device tooling (below) |

## Tooling (`crew.json` → `tooling`)

| Field | Req | Meaning |
|---|---|---|
| `tooling.os` | no* | Machine label (e.g. `"Windows 11, PowerShell 7"`) |
| `tooling.agents.<id>` | ≥1 | `{ run: [...], prompt?: "stdin"|"file", report?: "stdout"|"file", models?: [...] }`. `run` placeholders: `{model}`, `{effort}`, `{args}`, `{promptFile}`, `{reportFile}` |
| `tooling.workers` | with `implementation` | `{ shape: "run"|"background"|"none", start?, status?, send?, wakesParent? }`. `background` requires `start` & `status`; `wakesParent` only valid with `background` |
| `tooling.scheduler` | with scheduled jobs | `{ label, builtIn?: "cron"|"windows-task", create?, list?, runNow?, history? }` (create is preview-only, legacy list is ignored) |
| `tooling.browser`, `.linear` | no* | Screenshot tool & Linear access description |
| `tooling.gitHost` | no | Git host CLI (default `"gh"`, e.g. `"glab"`) |
| `tooling.skillDirs[]` | no | Directories where skill folders are linked |
| `tooling.instructionFiles[]` | no | Extra root instruction files besides `AGENTS.md`: `[{ path, text }]` |

## Command templates
Array of strings `[program, arg1, ...]`. `{placeholders}` expand; inner arrays (`["--model", "{model}"]`) drop whole if any placeholder inside is empty; `"{args}"` spreads `agents.<role>.args`. Unknown placeholders fail validation. Custom runner wrappers live in `<skills>/automations/local/` (never touched by `project-crew`).

## Template syntax & derived fields
`{{a.b}}`, `{{#if}}…{{else}}…{{/if}}`, `{{#unless}}`, `{{#each}}`, `<!-- FILL: … -->`. `scripts/crew.mjs` derives `enabledRoles`, `agents.<role>.label`, `automations[]`, `scheduler.*`, `fourEyes.{on,shape,wakesParent}`, `linear.sharedTeam`, `toolingText.*`, `sourceLabels[]`, `labels.{areas,sources,types}`, and forward-slash `paths.*`.
