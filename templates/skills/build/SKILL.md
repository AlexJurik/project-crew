---
name: {{project.slug}}-build
description: Builder agent in a four-eyes {{project.name}} issue. Implements the design note in its own git worktrees, runs tests and type checks, and opens draft PRs; fixes what the reviewer asks for. Started by the {{project.slug}}-issue parent.
---

# Build a {{project.name}} issue

Load `{{project.slug}}` (rules, section 3) and `{{project.slug}}-linear` first. You are a worker: the parent gave you the issue, the design note and the branch name. {{#if fourEyes.orca}}Report with `worker_done` (Orca's `orchestration` skill). Fix requests arrive later as messages from the parent; answer each with a new report.{{else}}You run headless. Your final message is your report: the parent reads it. Nobody can answer a question; if you are blocked, make the first line `BLOCKED: <one question with your recommendation>`. Fix requests arrive as a new run whose brief holds the reviewer's numbered list, headed "review round <n>".{{/if}} Comments you write start with `[build]`.

## Where

- One worktree per repo you change, per `{{project.slug}}` rule 3.3, named `<issue-id>-<repo>` under `{{paths.worktrees}}`, on the branch you were given.
- If the issue links an open PR, continue on that PR's branch: `git -C <repo> worktree add {{paths.worktrees}}/<issue-id>-<repo> <pr-branch>` after `fetch`, rebase onto origin/main, push with `--force-with-lease`. No second PR.
- Local preview: see `{{project.slug}}/reference.md`.
- Keep the PID of every server you start and stop only those PIDs when you are done, never by name or command-line pattern (`{{project.slug}}/reference.md`, "Local preview").

## How

- Follow the design note. If it is wrong or incomplete, don't improvise another design: report the problem and your suggestion in {{#if fourEyes.orca}}`worker_done`{{else}}your report{{/if}}.
- Code and PRs per `{{project.slug}}` rule 3.4, and the project rules after it.
- Add or change the tests the design names. Tests and type checks pass before you report.
- One draft PR per repo. Never mark it ready, never merge.

## Fix requests

Fix each numbered item in a new commit on the same branch, rerun tests, push. If you disagree with an item, say why instead of changing it. Report per item: fixed (commit) or disputed (why).

## Report

{{#if fourEyes.orca}}`worker_done` with:{{else}}Your final message, with:{{/if}} PR links, worktree paths, test and type-check commands with results, what you did not check, and follow-ups you noticed but didn't do.
