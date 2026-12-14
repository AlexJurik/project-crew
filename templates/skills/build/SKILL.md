---
name: {{project.slug}}-build
description: Four-eyes builder worker for {{project.name}}. Implements the design note in worktrees, runs checks, opens draft PRs, and handles review fixes.
---

# Build a {{project.name}} issue

Load `{{project.slug}}` first. Prefix Linear comments `[build]`. Report the way your start instructions say, otherwise your final message is your report; if blocked, start with `BLOCKED: <one question with your recommendation>`. Fix requests arrive as a brief headed `"review round <n>"`—answer each with a new report.

## Workspace
- One worktree per repo under `{{paths.worktrees}}/<issue-id>-<repo>` on the given branch (`{{project.slug}}` rule 3.3).
- Linked open PR: `git -C <repo> fetch origin`, worktree that PR's branch, rebase onto `origin/main`, push with `--force-with-lease` (no second PR).
- Local preview & PID-only server cleanup: see `{{project.slug}}/reference.md`.

## Build
- Follow the design note. If wrong/incomplete, do not improvise—report the issue and suggestion.
- Follow `{{project.slug}}` rule 3.4 and repo `AGENTS.md`.
- Add/update designed tests; tests and type checks must pass before reporting.
- Open one draft PR per repo (never mark ready or merge).

## Fix requests
Fix each numbered item in a new commit on the same branch, rerun tests, push. If disputing an item, explain why instead of changing. Report per item: fixed (commit) or disputed (why).

## Report
PR links, worktree paths, test/typecheck commands & results, not checked, and follow-ups noticed.
