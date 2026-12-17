# {{project.name}} workspace

Everything under `{{paths.root}}` belongs to {{project.name}}.

## In every session
1. Load `{{project.slug}}` (`{{paths.skills}}/{{project.slug}}/SKILL.md`) first — it holds the rules and routes to child skills.
2. Log real work on {{board.tool}} (project `{{board.project}}`{{#if board.team}}, team `{{board.team}}`{{/if}}): open/update an issue in **In Progress**, link PRs in **In Review**, file **Triage** follow-ups and **Needs decision** questions.
3. Never merge, push to a default branch, or deploy unless {{owner.name}} asks in this session (`push` = push branch).
4. Never switch branches in a main checkout; work in your own worktree under `{{paths.worktrees}}`.
5. Only {{owner.name}} moves issues to **Ready for agent**.
6. Never edit `{{paths.skills}}` directly; edit skills via a worktree branch + draft PR.
