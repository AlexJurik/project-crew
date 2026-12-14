---
name: {{project.slug}}-pr-hygiene
description: Daily read-only check of open {{project.name}} PRs for conflicts, failing checks, 14d staleness, or missing Linear issues.
---

# {{project.name}} PR hygiene

Load `{{project.slug}}` and `{{project.slug}}-linear`. Sign every comment `[{{roles.prHygiene.source}}]`. Read-only on GitHub and repos.

1. List open PRs across all GitHub repos in `{{project.slug}}/reference.md`:
   `gh pr list -R <owner>/<repo> --state open --json number,title,url,isDraft,updatedAt,mergeable,statusCheckRollup,headRefName`
2. Flag each PR with:
   - `mergeable == CONFLICTING`,
   - failing checks (except ones `{{project.slug}}/reference.md` marks as always failing on branches),
   - last commit ≥14 days old (`gh pr view <n> --json commits`; ignore `updatedAt`).
3. Match its Linear issue in project `{{linear.project}}` (branch ID—verify project is `{{linear.project}}`—or linked PR URL):
   - **Found:** comment only what is new since the last `[{{roles.prHygiene.source}}]` comment (nothing new → no comment).
   - **None:** file **Triage** (Source `{{roles.prHygiene.source}}`, Type `chore`, repo Area, `Open PR without an issue: <repo>#<n> <title>`, link PR + findings; max 3/run).
4. Comment on **In Review** issues whose linked PRs are all merged/closed (do not move them).
5. End with a short summary: PRs checked, comments added, issues created (1 line if clean).
