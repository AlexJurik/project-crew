---
name: {{project.slug}}-pr-hygiene
description: Daily check of open {{project.name}} pull requests (conflicts, failing checks, no commits for 14 days, PRs with no Linear issue), reported on the Linear board. Read-only on GitHub. Child of the {{project.slug}} skill; load it for a PR hygiene check or the "{{project.name}} PR hygiene" automation.
---

# {{project.name}} PR hygiene

Load `{{project.slug}}` (rules) and `{{project.slug}}-linear` (the board) first. Sign every comment `[{{roles.prHygiene.source}}]`.

Read-only on GitHub and in the repos: never comment on, push to, rebase or merge a PR.

1. List open PRs in every repo of `{{project.slug}}/reference.md` (Repos) that has a GitHub remote:
   `gh pr list -R <owner>/<repo> --state open --json number,title,url,isDraft,updatedAt,mergeable,statusCheckRollup,headRefName`
2. For each PR note:
   - merge conflicts (`mergeable` is `CONFLICTING`),
   - failing checks, except the ones `{{project.slug}}/reference.md` (Known quirks) says always fail on branches,
   - no new commit for 14 days or more: use the last commit's date (`gh pr view <n> --json commits`); `updatedAt` moves whenever a bot or a link touches the PR, so it doesn't count.
3. Find its Linear issue in project `{{linear.project}}`: the branch name holds an issue ID (such as `{{linear.team}}-12` in lower case), or an issue links the PR URL (search with the PR number and repo). An ID from the branch can belong to another project in the shared team: check the issue's project, and treat it as "no issue" if it isn't `{{linear.project}}`.
   - Issue found: comment only on what is new since your last `[{{roles.prHygiene.source}}]` comment on that issue. Nothing new means no comment.
   - No issue: create one in **Triage**, Source `{{roles.prHygiene.source}}`, Type `chore`, the repo's Area label, titled `Open PR without an issue: <repo>#<n> <title>`, with the PR linked and the findings listed. At most 3 new issues a run.
4. Issues in **In Review** whose PRs are all merged or closed: comment that, so {{owner.name}} can close them. Don't move them.
5. End with one short summary: PRs checked, comments added, issues created. Nothing wrong means say so in one line.
