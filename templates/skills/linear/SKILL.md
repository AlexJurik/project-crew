---
name: {{project.slug}}-linear
description: How to create, find and update issues on the {{project.name}} Linear board (project {{linear.project}} in the shared team {{linear.team}}): tools, states, labels, the issue template, duplicate checks, and how scheduled roles propose work. Child of the {{project.slug}} skill; load it whenever a {{project.name}} session logs work, findings or decisions on Linear.
---

# The {{project.name}} Linear board

Parent: `{{project.slug}}` (it says *when* to log). This skill says *how*.

Board: project `{{linear.project}}`{{#if linear.projectUrl}} ({{linear.projectUrl}}){{/if}} in team `{{linear.team}}`. The people's guide is the project document "How this board works".

## The team is shared; the project is yours

Team `{{linear.team}}` holds other products too, each in its own Linear project (Linear's free plan has few teams, so every product shares this one). Their issues have the same `{{linear.team}}-` prefix, the same states and the same labels. So:

- **Every list and search filters by project `{{linear.project}}`** (`project` in `list_issues`, `--project "{{linear.project}}"` in Orca). A team-only query returns other products' issues.
- **Every issue you create is in project `{{linear.project}}`.**
- **Never read, comment on, move or label an issue of another project**, even when its ID or title looks like yours. If one turns up, check its project before you act.
- States and labels belong to the team: never rename or delete one; other projects use it.

## Tools

Use whichever your session has:

- **Linear MCP** (`linear` or `linear-server`): `list_issues`, `get_issue`, `list_comments`, `save_issue`, `save_comment`, `save_document`.
- **Orca CLI** (any Orca session; where the executable is: `{{project.slug}}/reference.md`; Orca's `orca-linear` skill documents every command):
  - find: `orca linear list-issues --team {{linear.team}} --project "{{linear.project}}" --query "<words>" --state open --json`
  - read: `orca linear issue {{linear.team}}-12 --json` (check that its project is `{{linear.project}}`)
  - create: `orca linear save-issue --team {{linear.team}} --project "{{linear.project}}" --title "…" --body-file <file> --state Triage --label <label> --label <label> --json`
  - comment: `orca linear comment add {{linear.team}}-12 --body-file <file> --json`
  - move: `orca linear status set {{linear.team}}-12 --to "In Review" --json`
  - link a PR: `orca linear attach {{linear.team}}-12 --url <pr-url> --title "<repo>#123 <title>" --json`
  - add or remove one label, such as `agent-working`: `orca linear label add {{linear.team}}-12 --label <name> --json`, `orca linear label remove {{linear.team}}-12 --label <name> --json`
  - `--label` on save-issue replaces all labels; pass the full set.

Write long bodies to a temp file outside the repos and pass `--body-file`.

## States

| State | Who sets it | Use it for |
|---|---|---|
| Triage | Any agent | A suggestion {{owner.name}} hasn't looked at |
| Backlog | {{owner.name}} | Accepted, not scheduled |
| Needs decision | Any agent | Blocked on {{owner.name}}; the latest comment holds the question |
| Ready for agent | **{{owner.name}} only** | The queue the issue worker takes from{{#if roles.implementation}}, at most {{roles.implementation.maxIssues}} at a time{{/if}}. Also how {{owner.name}} approves a design: moving the issue back here |
| In Progress | The agent doing it | Work has started |
| In Review | The agent doing it | Draft PRs linked, or a result waiting for {{owner.name}} to read |
| Done | GitHub on merge, or the agent when no PR was needed | Finished |
| Canceled / Duplicate | {{owner.name}}, or an agent for its own duplicate | Not doing it |

## Labels

Every issue gets:

- **Area**, one or more: {{#each labels.areas}}`{{.}}` {{/each}}(`skills` is these skills and the automations).
- **Type**, one: {{#each labels.types}}`{{.}}` {{/each}}
- **Source**, one: where it came from.
  - `session`: an interactive session (someone talking to an agent).
  - `follow-up`: found while an agent worked another issue.
{{#each sourceLabels}}
  - `{{.name}}`: {{.what}}.
{{/each}}
- `human-only` when only {{owner.name}} can do it: deploys, production migrations, billing, merges, sign-ins.
{{#if roles.implementation}}
- `agent-working`: set and removed only by the agent working the issue for the issue worker. The precheck starts a new run only while fewer than {{roles.implementation.maxIssues}} open issues of the project have it.
- `four-eyes`: {{owner.name}} wants design, build and an independent review/test for this issue, whatever its size (`{{project.slug}}-issue` section 2).
{{/if}}

## Before creating: look for duplicates

Search project `{{linear.project}}`'s open issues and those closed in the last 60 days with two or three distinctive words from your title. If one matches, comment on it instead. Link related issues ("related to {{linear.team}}-n", or `relatedTo` / `blockedBy` in `save_issue`).

## Writing an issue

Write for {{owner.name}}: short sentences, the same word for the same thing, no jargon they didn't use. The title says the outcome, for example "Retry a failed upload automatically", not "Investigate uploads".

```
## Goal
One or two sentences: what changes for a customer or visitor.

## Context
What you saw, with links (PRs, files, numbers, the session that found it).

## Acceptance criteria
- [ ] Checkable statements.

## Repos and deploy order
Which repos; which part deploys first.

## Decisions already made
What {{owner.name}} decided. Agents don't reopen these.

## Out of scope
What not to touch.
```

Put file lists, plans, queries and logs at the end in a collapsible section (Linear opens one with `>>>` and its title, and closes it with `>>>` on its own line):

```
>>> Agent notes
…
>>>
```

## Comments

Agents may post through {{owner.name}}'s Linear account, so the author shown can be {{owner.name}}. The prefix is how everyone tells comments apart: **a comment without a `[name]` prefix is {{owner.name}}'s**, and it overrides the description.

Start every comment with your name in brackets: your agent's name in a session (such as `[claude]` or `[codex]`), your role in the issue worker (`[parent]`, `[design]`, `[build]`, `[review]`), or the job's Source label such as `[product-owner]`. Say what happened, then what's next. For a hand-off:

```
[<agent>] Ready for review.
- PRs: <links>
- Tests: <commands and results>
- Not checked: <for example, not checked in a browser>
- After merge: <migrations, deploy order, or "nothing">
- Overlaps: <other open PRs touching the same files, or "none">
```

## Proposing work

The scheduled roles that review and suggest (product owner, scaling, marketing, sales, digest and the like) share these rules. Their own skill says what to look at; this section says how to hand it over.

**Never:**

- Move an issue to Backlog, Ready for agent, In Progress or Done. Proposals go to **Triage**; questions to **Needs decision**. {{owner.name}} approves by moving an issue to Ready for agent.
- Build, publish, post, send messages or emails, or change setup in any tool. Drafts go in issues.
- Write a customer's or person's name or email into Linear or a report.

**Ground first.** Read project `{{linear.project}}`'s open issues in your area and its issues with your Source from the last 90 days, **Canceled** ones too: Canceled means {{owner.name}} said no, so propose it again only with new evidence and say what is new. Read your last report and its comments: {{owner.name}}'s comments there ("file idea 4", "drop 2", "dig into 3") are instructions for this run; do them first.

**Rank ideas** by impact on the goal ({{project.goal}}), then confidence (numbers, customer words, a competitor fact; a hunch alone is low), then effort after looking at the code. Drop hunch-only ideas unless they are cheap to test; then propose the test.

**The report, every run:** a Linear document in project {{linear.project}}, titled `<Role> <YYYY-MM-DD>`:

```
# <Role> <date>
<one line: the most important thing>

## Numbers
What moved, with the periods compared.

## What I found
The evidence behind the ideas, each point with its source.

## Ideas, ranked
| # | Idea | Kind | Impact | Confidence | Effort | Filed as |
Every idea, filed or not; one or two lines each below the table.

## Questions for {{owner.name}}
At most 3, each with your recommendation.

## Earlier ideas
What happened on the board to the last report's ideas.
```

**Issues, at most 3 new per run:** {{owner.name}}'s requests from report comments first, then the top ideas. A choice only {{owner.name}} can make (a price, a market, a budget) is a **Needs decision** issue with one question and your recommendation; it counts toward the 3. Each issue: **Triage**, your Source label, its Areas and Type, the template above, written so the issue worker can do it the day it moves to Ready for agent, with a link to the report. New evidence for an existing issue is a comment on it, not a new issue.

If Linear is unreachable, put the whole report in the final message and list the issues you would have created.
