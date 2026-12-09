# {{project.name}} skills

Skills and automation scripts for every agent that works on {{project.name}} (Claude Code, Codex, and the scheduled jobs). The live copy is `{{paths.skills}}`, always on `main`. It was set up by the `project-crew` skill; `crew.json` holds the project's facts and roles, `crew.lock.json` the templates it was rendered from.

- `{{project.slug}}`: the parent. Routing, the rules (section 3), logging on Linear, scheduled runs.
  - `reference.md`: facts that change (repos, data, IDs, known quirks).
- `{{project.slug}}-linear`: how to use the Linear board (project {{linear.project}} in the shared team {{linear.team}}) and how roles propose work.
{{#each enabledRoles}}
- {{.title}}: {{#each .skills}}`{{.}}` {{/each}}
{{/each}}
{{#each custom}}
- {{.title}}: `{{.skill}}`
{{/each}}
- `automations/`: `run-job.mjs` (runs one scheduled job headless: what every scheduler but Orca calls), `agent-command.mjs` (each agent's headless command line, for the scripts that start one), `sync-skills.mjs` (every scheduled job runs it first){{#if roles.implementation}}, `ready-check.mjs` (the issue worker's precheck){{/if}}{{#if fourEyes.orca}}, `worker-launch.mjs` (checks a four-eyes worker's agent and model with Orca and prints its launch flags){{/if}}{{#if fourEyes.cli}}, `worker-launch.mjs` (checks a four-eyes worker's agent and model with one short run of its CLI and prints its launch flags), `worker-run.mjs` (starts a four-eyes worker as a headless agent run and waits for its report){{/if}}.

Each rule is written once, in `{{project.slug}}/SKILL.md` section 3. Child skills point to it.

<!-- FILL: skills and files this project keeps by hand, outside project-crew (workflows, prompts, data files), or delete this comment. -->

## How agents find these skills

- Every skill folder is linked (a directory junction) into `%USERPROFILE%\.claude\skills` and `%USERPROFILE%\.agents\skills`, so Claude Code and Codex list them.
- `{{paths.root}}/AGENTS.md` (and `CLAUDE.md`, which imports it) holds the rules no session may skip and tells every session to load `{{project.slug}}`.

## Scheduled jobs

{{#if automations}}
Run by {{scheduler.label}}. Run one now: {{scheduler.runNow}}.

{{#each automations}}
- **{{.name}}** (`{{.schedule}}`, {{.timezone}}): skill `{{.skill}}`.
{{/each}}
{{else}}
None.
{{/if}}

## Changing a skill

Like code: a branch in a worktree under `{{paths.worktrees}}`, a draft PR, {{owner.name}} merges. Never edit the live checkout. `automations/sync-skills.mjs` fast-forwards it to `origin/main`: every scheduled job runs it first{{#if roles.implementation}}, and so does the issue worker's precheck{{/if}}. To pick up a merge sooner, `git -C "{{paths.skills}}" pull --ff-only`.

To add a role or take newer templates, ask an agent to run `project-crew` for {{project.name}}.
