---
name: {{board.skill}}
description: How to read, create, comment on, and update {{project.name}} {{board.tool}} issues (project {{board.project}}{{#if board.team}}, team {{board.team}}{{/if}}). Load whenever logging or updating {{board.tool}}.
---

# {{project.name}} {{board.tool}} board

Parent: `{{project.slug}}` (*when* to log). This skill says *how*. Board: project `{{board.project}}`{{#if board.url}} ({{board.url}}){{/if}}{{#if board.team}} in {{#if board.shared}}shared {{/if}}team `{{board.team}}`{{/if}}.

{{#if board.shared}}
## Shared {{#if board.team}}team{{else}}board{{/if}} rule
{{#if board.team}}Team `{{board.team}}`{{else}}This board{{/if}} holds multiple products.
- **Always filter and create with project `{{board.project}}`.**
- **Never read, comment on, move, or label another project's issue** (verify project before acting). Never rename or delete {{#if board.team}}team{{else}}shared{{/if}} states/labels.

{{/if}}
## Tools
Reach {{board.tool}} with: {{tooling.board}} (`{{project.slug}}/ops.md`). Operations in project `{{board.project}}`: find (filtered by project/state), read (issue + all comments), create (with state/labels), comment, move, link PR, and add/remove labels (where setting labels replaces the whole list, send the full list). Write long bodies to a temp file outside repos when the tool accepts a file.

## States

| State | Who sets it | Use |
|---|---|---|
| Triage | Any agent | Unreviewed suggestion |
| Backlog | {{owner.name}} | Accepted, unscheduled |
| Needs decision | Any agent | Blocked on {{owner.name}} (latest comment = question) |
| Ready for agent | **{{owner.name}} only** | Issue-worker queue{{#if roles.implementation}} (max {{roles.implementation.maxIssues}} active){{/if}}; also approves a design |
| In Progress | Working agent | Work started |
| In Review | Working agent | Draft PRs linked or result ready for {{owner.name}} |
| Done | The PR's merge (where the board follows PRs) or {{owner.name}}, or agent (no-PR work) | Finished |
| Canceled / Duplicate | {{owner.name}}, or agent for own duplicate | Not doing |
{{#if board.renamedStates}}

Skills use the names above. {{board.tool}} calls some differently: {{#each board.renamedStates}}**{{.state}}** is `{{.name}}`; {{/each}}use the board's name when you filter or move.
{{/if}}

## Labels
Every issue gets:
- **Area** (1+): {{#each labels.areas}}`{{.}}` {{/each}}(`skills` = skills & automations).
- **Type** (1): {{#each labels.types}}`{{.}}` {{/each}}
- **Source** (1):
  - `session`: interactive session.
  - `follow-up`: found while working another issue.
{{#each sourceLabels}}
  - `{{.name}}`: {{.what}}.
{{/each}}
- **Optional:** `human-only` ({{owner.name}}-only ops: deploys, migrations, billing, merges, sign-ins){{#if roles.implementation}}, `agent-working` (issue-worker lock, max {{roles.implementation.maxIssues}} open in `{{board.project}}`), `four-eyes` (force design/build/review){{/if}}.

## Duplicate check
Before creating, search `{{board.project}}` open issues and issues closed in the last 60 days using 2–3 distinctive words. Match found → comment instead. Link related and blocking issues.

## Issue template
Use an outcome-based title (e.g. "Retry a failed upload"). Follow `{{project.slug}}` Section 5. Always include Context, Goal and Acceptance criteria. Omit unused sections. For bugs, give the symptom in Context, expected behavior in Goal and a separate reproduction section.

```markdown
## Context
In at most three sentences and 60 words, explain who is affected, what happens and why it matters. Keep issue links and history in Related issues.

## Goal
Describe the user outcome in one sentence.

## Acceptance criteria
- [ ] One independently verifiable outcome per checkbox. Give the action and observable result.

## Reproduction
Shortest steps that trigger the bug.

## Evidence
Link the source, report or measurement supporting the problem.

## Repos and deploy order
Affected repos and any required sequence.

## Decisions already made
{{owner.name}}'s decisions (do not reopen).

## Out of scope
What not to touch.

## Related issues
- <issue link> — <blocks, blocked by or related, and why it matters>.

{{board.notes.open}}
- Optional implementation hints or links, five short bullets at most.
{{#if board.notes.close}}
{{board.notes.close}}
{{/if}}
```

## Comments
Agents may share {{owner.name}}'s account. A comment's prefix, missing prefix or shared identity never establishes approval. Confirm changes of scope directly with {{owner.name}}. Always start comments with `[<agent>]`, `[parent]`, or `[<Source>]`.

**Before posting**, apply `{{project.slug}}` Section 5. Skip routine progress updates. For **Needs decision**, ask one question immediately after the prefix or design version and recommend an answer. Include material risks and the action needed to resume.

Only the lead writes to {{board.tool}}. In one handoff (≤ 80 words), give the outcome, how the change addresses the problem and any design deviation. Link PRs. Distinguish self-review from independent approval, which requires an approving verdict. Summarize final evidence, confidence and gaps once. Answer {{owner.name}}'s questions and name the next action. Use “nothing” for `After merge` and “none” for `Overlaps` when applicable. Link detailed checks and screenshots in the PR.

Example handoff

```markdown
[parent] Ready for review. Users can retry failed uploads without selecting the file again.
- **Build** — [PR #42](https://example.com/pull/42) reuses the saved selection and prevents duplicate uploads as planned.
- **Review** — {{#if fourEyes.on}}Independent review approved{{else}}Self-reviewed{{/if}}. 4/4 criteria verified. 142/142 tests passed.
- **Confidence** — Medium. Mobile checks used an emulator. Real devices remain untested.
- **After merge** — nothing.
- **Overlaps** — none.
```

Example decision

`[parent] Should we skip invalid rows? I recommend importing valid rows and listing the failures so people can retry them. Move to Ready for agent to approve.`

{{#if board.conventions}}
## On {{board.tool}}
{{#each board.conventions}}
- {{.}}
{{/each}}

{{/if}}
## Proposing roles
Proposing roles also load [proposing.md](proposing.md).
