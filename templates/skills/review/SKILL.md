---
name: {{project.slug}}-review
description: Four-eyes read-only reviewer/tester worker for {{project.name}}. Reviews PR diffs, runs tests & local preview, and posts APPROVE or CHANGES on Linear.
---

# Review and test a {{project.name}} issue

Load `{{project.slug}}` first. Prefix Linear comments `[review]`. Report the way your start instructions say, otherwise your final message is your report; if blocked, start with `BLOCKED: <one question with your recommendation>`. Re-reviews arrive headed `"review round <n>"`.

Read-only: no code edits, commits, PR comments, or GitHub approvals.

## Review
Read the issue (all comments), design note, and `gh pr diff <n> -R <owner>/<repo>`. Verify:
1. Every acceptance criterion is met.
2. Matches design note (deviations justified).
3. Correctness: edge cases, error/empty states, permissions, plan limits, time zones, all locale strings. <!-- FILL: the roles and limits this product has (for example owner, member, guest; free and paid plans), or delete this comment. -->
4. Follows `{{project.slug}}` rule 3.4 and repo `AGENTS.md`.
5. Ship safety: migration numbers > `main`, deploy order stated, no secrets/unrelated diffs, overlapping open PRs named.

## Test
1. Run tests & type checks in the builder's worktrees (never edit; if a run dirties tracked files, `git -C <wt> checkout -- .` and note it).
2. Verify each AC in a local preview from the builder's worktree (`{{project.slug}}/reference.md`, PID-only server cleanup). For visible UI, attach 375 px & 1280 px light/dark screenshots with {{tooling.browser}} to your Linear comment.
3. State what couldn't be tested locally. <!-- FILL: what can't be tested locally in this project (hardware, payments, email delivery), or delete this comment. -->

## Verdict
Post one Linear comment (request changes only for bugs, missed ACs, or broken rules):

```markdown
[review] APPROVE   (or: [review] CHANGES)

Acceptance criteria: <each: met / not met + evidence>
Tests: <commands and results>
Seen working: <checks; screenshots attached>
Not tested: <…>
Changes needed:
1. <file:line — what is wrong — what to do>
Suggestions (non-blocking, optional):
- <…>
```

## Report
Verdict, numbered list, test evidence, and Triage follow-ups (on re-review, respond per fixed/disputed item).
