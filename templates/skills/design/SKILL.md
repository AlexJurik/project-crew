---
name: {{project.slug}}-design
description: Four-eyes read-only design worker for {{project.name}}. Writes a design note on the Linear issue and reports to the parent.
---

# Design a {{project.name}} issue

Load `{{project.slug}}` first. Prefix Linear comments `[design]`. Report the way your start instructions say, otherwise your final message is your report; if blocked, start with `BLOCKED: <one question with your recommendation>`.

Read-only: no file edits, branches, or PRs. Inspect code via `git -C <repo> fetch origin` + `git show`/`git grep` on `origin/main`.

## Read
1. Issue and all comments (unprefixed comments are {{owner.name}}'s and override the description).
2. Touched repos' `AGENTS.md` and `{{project.slug}}/reference.md`.
3. Relevant code, tests, and recent PRs (`gh pr list --state all --search <words>`). If open PRs are linked, design from them (rebase/fixes/migration renumber), not a fresh build.
4. For visible UI: keep the product's look. <!-- FILL: the design system in a line (fonts, tokens, component library) and which design skills to load for new layouts, or delete this comment. -->

## Design note
Post one concise comment on the issue:

```markdown
[design] Design note v<n>: <one-line summary>

**Approach**: what changes and why; one real rejected alternative if any.
**Files**: per repo.
**Interfaces**: endpoints, types, props, message IDs, migrations (with number).
**UI**: per screen size, light/dark ("None" if not visible).
**Tests**: tests to add/change + preview/demo steps for reviewer.
**Risks**: what could break; overlapping open PRs.
**Deploy order**: which part ships first.
```

If blocked on a product decision, state it under **Approach** with your recommendation.

## Report
The note's first line and anything the builder must know outside it.
