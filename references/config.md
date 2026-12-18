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
| `roles.<key>` | no | `true` or `{ enabled, schedule?, source?, agent?, maxIssues?, workspace? }` |
| `custom[]` | no | Unlimited custom agents: `{ slug, title, name?, purpose, delivers?, schedule?, proposesOnly?, agent?, workspace? }` |
| `custom[].name` | no | The job's full name, used as written. Default `<project.name> <title lower-cased>`. Two jobs (built-in or custom) whose names differ only in case are refused |
| `custom[].delivers` | no | One sentence ending with a full stop: what a run leaves behind besides proposals and PRs. A role proposes (`proposesOnly: true`), delivers (`delivers`) or builds (neither); `delivers` with `proposesOnly: true` is refused |
| `workspace` (on `roles.<key>` and `custom[]`) | no | `{ repo, newWorktreeFrom? }`: the job runs in that `repos[].folder` checkout, or with `newWorktreeFrom` (a git ref such as `origin/main`) in a new worktree of it made from that ref each run. Without it the job runs in `project.root`. An unknown repo is refused, and so is a ref that starts with `-` or holds anything but letters, digits and `. _ / @ -`. The new branch `crew/<skill>/<stamp>` tracks nothing, so a push never aims at the ref |
| `tooling` | yes | Confirmed device tooling (below) |

## Tooling (`crew.json` → `tooling`)

| Field | Req | Meaning |
|---|---|---|
| `tooling.os` | no* | Machine label, as the owner says it (e.g. `"Sam's work laptop"`) |
| `tooling.platform` | yes | `{ osType, about }`: the machine layer `automations/platform.mjs` was generated for (`os.type()` there) and one line on how it finds, starts and stops programs ([platform.md](platform.md)). Every script that starts a command refuses a layer written for another `osType` |
| `tooling.agents.<id>` | ≥1 | `{ run: [...], prompt?: "stdin"|"file", report?: "stdout"|"file", models?: [...] }`. `run` placeholders: `{model}`, `{effort}`, `{args}`, `{promptFile}`, `{reportFile}` |
| `tooling.workers` | with `implementation` | `{ shape: "run"|"background"|"none", start?, status?, send?, wakesParent? }`. `background` requires `start` & `status`; `wakesParent` only valid with `background` |
| `tooling.scheduler` | with scheduled jobs | `{ label, create?, list?, runNow?, history? }` for whatever scheduler the owner uses (create is preview-only, legacy list is ignored). project-crew ships no scheduler: `builtIn` is refused |
| `tooling.browser`, `.linear` | no* | Screenshot tool & Linear access description |
| `tooling.gitHost` | no | Git host CLI (default `"gh"`, e.g. `"glab"`) |
| `tooling.skillDirs[]` | no | Directories where skill folders are linked |
| `tooling.instructionFiles[]` | no | Extra root instruction files besides `AGENTS.md`: `[{ path, text }]` |

## Command templates
Array of strings `[program, arg1, ...]`. `{placeholders}` expand (`tooling.scheduler.create` also gets `{workdir}`, the folder the job runs in, and `{newWorktreeFrom}`, empty without a new worktree); inner arrays (`["--model", "{model}"]`) drop whole if any placeholder inside is empty; `"{args}"` spreads `agents.<role>.args`. Unknown placeholders fail validation. Every command starts through the crew's machine layer (`<skills>/automations/platform.mjs`, [platform.md](platform.md)), which passes each argument to the program unchanged. Custom runner wrappers live in `<skills>/automations/local/` (never touched by `project-crew`).

## Template syntax & derived fields
`{{a.b}}`, `{{#if}}…{{else}}…{{/if}}`, `{{#unless}}`, `{{#each}}`, `<!-- FILL: … -->`. `scripts/crew.mjs` derives `enabledRoles`, `agents.<role>.label`, `automations[]`, `scheduler.*`, `fourEyes.{on,shape,wakesParent}`, `linear.sharedTeam`, `toolingText.*`, `sourceLabels[]`, `labels.{areas,sources,types}`, and forward-slash `paths.*`.
