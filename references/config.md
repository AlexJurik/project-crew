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
| `board.tool`, `.project` | yes | The board tool's name as the owner says it, and this project's place on it (what agents filter and create with). No tool is the default ([board-setup.md](board-setup.md)) |
| `board.team`, `.issueKey`, `.shared` | no | The level above the project, where the tool has one; the prefix of issue IDs (`KEY-123`); `true` when the place holds other products too (default `false`) |
| `board.reports`, `.notes`, `.prLinks` | no* | Where a proposing role's report goes (a phrase; missing renders `FILL`); `{ open, close? }` for a collapsed agent-notes section (default: a plain `## Agent notes` heading); one sentence on how PRs get linked |
| `board.states`, `.conventions[]`, `.skill` | no | `{ "<crew state>": "<its name on the board>" }` for states the board calls differently; sentences on how this tool keeps what the crew needs; the board skill's suffix (default `board`: `<slug>-board`) |
| `board.workspace`, `.url`, `.extraAreas[]`, `.extraSources[]` | no | Shown in the reference; extra Area labels; Sources of jobs made by hand (`{ name, what }`; Area & Source names may not collide) |
| `linear` | — | The `board` block's older name (`team`, `project`, `teamMode`, `workspace`, `projectUrl`, `extraAreas[]`, `extraSources[]`). Still read: such a crew keeps `<slug>-linear`. Not together with `board` |
| `agents.{design,build,review,automation}` | as needed | `{ agent, model?, effort?, args? }` (`agent` must exist in `tooling.agents`; `effort` requires `model`; `args` = string array) |
| `roles.<key>` | no | `true` or `{ enabled, purpose?, schedule?, source?, agent?, maxIssues?, workspace? }`. `roles.unslopUi` takes only `true` or `{ enabled }`, because it never runs on a schedule |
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
| `tooling.workers` | with `implementation` | `{ shape: "run"|"background"|"none", start?, status?, send?, wakesParent? }`. `background` requires `start` & `status`; `wakesParent` only valid with `background`. The `status` command's exit codes: [automations.md](automations.md) |
| `tooling.scheduler` | with scheduled jobs | `{ label, create?, list?, runNow?, history? }` for whatever scheduler the owner uses (create is preview-only) |
| `tooling.browser` | no | Screenshot tool, if there is a UI |
| `tooling.board` | no* | How agents reach the board (`tooling.linear` is its older name) |
| `tooling.precheck` | with a scheduled issue worker | `{ working: [...], ready: [...] }` (two command templates that list issue IDs, one per line; commands start through `automations/platform.mjs`). Placeholders: `{project}`, `{team}`, `{state}`, `{workingLabel}`, `{humanLabel}`, `{root}` ([board-setup.md](board-setup.md)) |
| `tooling.gitHost` | no | Git host CLI (default `"gh"`, e.g. `"glab"`) |
| `tooling.skillDirs[]` | no | Directories where skill folders are linked |
| `tooling.instructionFiles[]` | no | Extra root instruction files besides `AGENTS.md`: `[{ path, text }]` |

## Command templates
Array of strings `[program, arg1, ...]`. `{placeholders}` expand (`tooling.scheduler.create` also gets `{workdir}`, the folder the job runs in, and `{newWorktreeFrom}`, empty without a new worktree); inner arrays (`["--model", "{model}"]`) drop whole if any placeholder inside is empty; `"{args}"` spreads `agents.<role>.args`. Unknown placeholders fail validation. Every command starts through the crew's machine layer (`<skills>/automations/platform.mjs`, [platform.md](platform.md)), which passes each argument to the program unchanged. Custom runner wrappers live in `<skills>/automations/local/` (never touched by `project-crew`).

## Template syntax & derived fields
`{{a.b}}`, `{{#if}}…{{else}}…{{/if}}`, `{{#unless}}`, `{{#each}}`, `<!-- FILL: … -->`. `scripts/crew.mjs` derives `enabledRoles`, `agents.<role>.label`, `automations[]`, `scheduler.*`, `fourEyes.{on,shape,wakesParent}`, `board.{skill,idShape,readyState,renamedStates}` (plus the board block's defaults), `precheck.{way,text}`, `toolingText.*`, `sourceLabels[]`, `labels.{areas,sources,types}`, and forward-slash `paths.*`.
