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
Reach {{board.tool}} with: {{tooling.board}} (`{{project.slug}}/ops.md`). Operations in project `{{board.project}}`: find (filtered by project/state), read (issue + all comments), create (with state/labels), comment, move, set priority, link PR, and add/remove labels (where setting labels replaces the whole list, send the full list). Write long bodies to a temp file outside repos when the tool accepts a file.

## States

| State | Who sets it | Use |
|---|---|---|
| Triage | Any agent | Unreviewed suggestion |
| Backlog | {{owner.name}} | Accepted, unscheduled |
| Needs decision | Any agent | Blocked on {{owner.name}} (latest comment = question) |
| Ready for agent | **{{owner.name}} only** | Issue-worker queue{{#if roles.implementation}} (max {{roles.implementation.maxIssues}} active){{/if}}; also approves a design waiting in Needs decision{{#if roles.implementation}} (a scope change also needs `scope-approved`){{/if}} |
| In Progress | Working agent | Work started |
| In Review | Working agent | Open PRs linked or result ready for {{owner.name}} |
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
- **Optional:** `human-only` ({{owner.name}}-only ops: deploys, migrations, billing, merges, sign-ins){{#if roles.implementation}}, `agent-working` (issue-worker lock, max {{roles.implementation.maxIssues}} open in `{{board.project}}`), `four-eyes` (force design/build/review), `scope-approved` / `scope-rejected` (**{{owner.name}} only**: answers the latest scope question, `{{project.slug}}-issue` Section 1){{/if}}.

## Priority
Applies where the board has priorities; without them, pull oldest first. If the board uses its own scale, map these levels to it.

| Priority | When to pull |
|---|---|
| Urgent | Before everything else |
| High | First when nothing is Urgent |
| Medium | Only when no Urgent or High issue is in the list |
| Low | Only when no Urgent, High or Medium issue is in the list |
| None | Set one first, then pull by it |

The list is the issues you may work on now: approved, not `human-only`, not blocked. Within the same priority, pull the oldest first. An issue {{owner.name}} names in the session comes before the list.

**Setting it:** give a priority to every issue you create and every issue without one that you consider pulling. Choose by Type, and take the higher level when more users, money or data are affected:

| Work | Priority |
|---|---|
| `Bug`, incident, security | Urgent when it is happening now, exposes or loses data, or blocks a core flow; otherwise High |
| `Feature`, `Improvement` | High when it clearly moves the project's goal; otherwise Medium |
| `refactor`, `content`, `research`, `chore` | Medium when other work or a date depends on it; otherwise Low |

Never change a priority that is already set. If the evidence says it should differ, recommend that in a comment. Setting a priority never approves an issue.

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
- [ ] AC1 — One independently verifiable outcome per checkbox. Give the action and observable result.

## Success measurement
- **Baseline** — Starting value, population, dates and source. If unknown, say what is missing and how to establish it.
- **Primary metric** — User outcome, eligible population, numerator and denominator for a rate, and desired direction or agreed target.
- **Secondary metrics** — Optional signals that explain the outcome.
- **Evaluation** — When to compare with baseline after release (date, period or sample size), using which source and who will review it if known.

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

Include Success measurement only for a measurable product goal. Omit it for routine work without such a goal. Never invent a baseline, target or result. For example, measure the share of failed uploads completed within 24 hours. Compare the next 100 failures after release with the previous 100 using upload events. Retry clicks help explain the result.

## Comments
Agents may share {{owner.name}}'s account. A comment's prefix, missing prefix or shared identity never establishes approval. {{#if roles.implementation}}{{owner.name}} confirms a change of scope in the session or with `scope-approved` / `scope-rejected`.{{else}}Confirm changes of scope directly with {{owner.name}}.{{/if}} Always start comments with `[<agent>]`, `[parent]`, or `[<Source>]`.

**Before posting**, apply `{{project.slug}}` Section 5. Skip routine progress updates. For **Needs decision**, ask one question immediately after the prefix or design version and recommend an answer. Include material risks and the action needed to resume.

Only the lead writes to {{board.tool}}. For proposed scope changes, use **Deviations from acceptance criteria** in the visible request. Record the confirmed decision and revised criteria with the issue. Preserve the original IDs and identify superseded requirements.

In one handoff (summary ≤ 80 words), give the outcome, approach and approved deviations. Link PRs. Distinguish self-review from independent approval, which requires an approving verdict. Show verified/total, each failure or gap and why, confidence and next action. Answer {{owner.name}}'s questions. Use “nothing” for `After merge` and “none” for `Overlaps` when applicable.

Include one result per criterion inline or link directly to the complete results in the PR or other durable evidence {{owner.name}} can open. If no link is available, put the rows below the summary. Keep failures and gaps in the summary even when linked. For measurable product goals, show the outcome or “Pending” and the evaluation point.

Example handoff

```markdown
[parent] Ready for review. Users can retry a failed upload.
- **Build** — [PR #42](https://example.com/pull/42) keeps the file selected. Automatic retry deferred as agreed (AC4).
- **Review** — {{#if fourEyes.on}}Independent review approved{{else}}Self-reviewed{{/if}}. [3/3 criteria verified](https://example.com/pull/42#verification). 142/142 tests passed.
- **Confidence** — Medium. Mobile checks used an emulator. Real devices remain untested.
- **Product impact** — Pending. Check 24-hour recovery after 100 failures.
- **After merge** — nothing.
- **Overlaps** — none.
```

Example verification linked from the handoff

| Criterion | Result | Evidence |
|---|---|---|
| AC1 — Retry available | Verified | Disconnecting showed Retry. |
| AC2 — File retained | Verified | Retrying sent the original file without another selection. |
| AC3 — No duplicates | Verified | A lost response followed by retry created one record. |

Example decision

`[parent] Should we import valid rows when a file contains errors? **Deviations from acceptance criteria** — AC2 requires rejecting the whole file. I recommend importing valid rows so users only retry the failures. Confirm the change directly, then move to Ready for agent.`

{{#if board.conventions}}
## On {{board.tool}}
{{#each board.conventions}}
- {{.}}
{{/each}}

{{/if}}
## Proposing roles
Proposing roles also load [proposing.md](proposing.md).
