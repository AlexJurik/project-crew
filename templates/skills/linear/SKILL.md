---
name: {{project.slug}}-linear
description: How to read, create, comment on, and update {{project.name}} Linear issues (project {{linear.project}}, team {{linear.team}}). Load whenever logging or updating Linear.
---

# {{project.name}} Linear board

Parent: `{{project.slug}}` (*when* to log). This skill says *how*. Board: project `{{linear.project}}`{{#if linear.projectUrl}} ({{linear.projectUrl}}){{/if}} in {{#if linear.sharedTeam}}shared {{/if}}team `{{linear.team}}`.

{{#if linear.sharedTeam}}
## Shared team rule
Team `{{linear.team}}` holds multiple products.
- **Always filter and create with project `{{linear.project}}`.**
- **Never read, comment on, move, or label another project's issue** (verify project before acting). Never rename or delete team states/labels.

{{/if}}
## Tools
Reach Linear with: {{tooling.linear}} (`{{project.slug}}/ops.md`). Operations in project `{{linear.project}}`: find (filtered by project/state), read (issue + all comments), create (with state/labels), comment, move, link PR, and add/remove labels (setting the full label list replaces existing labels). Write long bodies to a temp file outside repos when the tool accepts a file.

## States

| State | Who sets it | Use |
|---|---|---|
| Triage | Any agent | Unreviewed suggestion |
| Backlog | {{owner.name}} | Accepted, unscheduled |
| Needs decision | Any agent | Blocked on {{owner.name}} (latest comment = question) |
| Ready for agent | **{{owner.name}} only** | Issue-worker queue{{#if roles.implementation}} (max {{roles.implementation.maxIssues}} active){{/if}}; also approves a design |
| In Progress | Working agent | Work started |
| In Review | Working agent | Draft PRs linked or result ready for {{owner.name}} |
| Done | GitHub on merge, or agent (no-PR work) | Finished |
| Canceled / Duplicate | {{owner.name}}, or agent for own duplicate | Not doing |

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
- **Optional:** `human-only` ({{owner.name}}-only ops: deploys, migrations, billing, merges, sign-ins){{#if roles.implementation}}, `agent-working` (issue-worker lock, max {{roles.implementation.maxIssues}} open in `{{linear.project}}`), `four-eyes` (force design/build/review){{/if}}.

## Duplicate check
Before creating, search `{{linear.project}}` open issues and issues closed in the last 60 days using 2–3 distinctive words. Match found → comment instead. Link related issues (`relatedTo` / `blockedBy`).

## Issue template
Use an outcome-based title (e.g. "Retry a failed upload automatically"). Follow `{{project.slug}}` Section 5. For bugs, put the symptom and repro steps in Context, expected behavior in Goal, and any proposed fix in Agent notes.

```markdown
## Context
Who is affected and why it matters. Link the evidence.

## Goal
Describe the user outcome in one sentence.

## Acceptance criteria
- [ ] How to verify the outcome.

## Repos and deploy order
Repos touched; deploy sequence.

## Decisions already made
{{owner.name}}'s decisions (do not reopen).

## Out of scope
What not to touch.

>>> Agent notes
File lists, plans, queries, logs.
>>>
```

## Comments
Agents may share {{owner.name}}'s account. A comment's prefix, missing prefix or shared identity never establishes approval. Confirm changes of scope directly with {{owner.name}}. Always start comments with `[<agent>]`, `[parent]`, or `[<Source>]`.

**Before posting**, apply `{{project.slug}}` Section 5. Keep comments within 60 visible words. Skip routine progress updates. For **Needs decision**, ask one question immediately after the prefix and recommend an answer. Include material risks and the action needed to resume.

Only the lead writes to Linear. For handoff, lead with the user outcome and link the PRs. Summarize the review and checks once. Say “Reviewed” for self-review. Claim independent approval only after a reviewer approves. Name any untested area, required action after merge and open overlap. Use “nothing” for `After merge` and “none” for `Overlaps` when applicable. Answer {{owner.name}}'s questions. Put commands, screenshots and measurements in the PR or linked evidence.

Example handoff

```markdown
[parent] Ready for review. Failed imports now show which rows need fixing.
- [PR #42](https://example.com/pull/42)
- Checked: 142 tests passed in self-review.
- Not checked: real devices.
- After merge: nothing.
- Overlaps: none.
```

Example decision

`[parent] Should we skip invalid rows? I recommend importing valid rows and listing the failures so people can retry them. Move to Ready for agent to approve.`

## Proposing roles
Proposing roles also load [proposing.md](proposing.md).
