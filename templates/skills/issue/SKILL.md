---
name: {{project.slug}}-issue
description: Execute one {{project.name}} Linear issue ({{#if fourEyes.on}}one-agent or four-eyes{{else}}one-agent mode{{/if}}) from Ready for agent to hand-off. Load for {{linear.team}}-<n>, "pick up", or issue worker runs.
---

# Working a {{project.name}} issue

Load `{{project.slug}}` and `{{project.slug}}-linear` first. Prefix comments `[parent]`.

## 1. Choose & claim

1. Take the named issue; otherwise pick the highest-priority (Urgent→None), oldest **Ready for agent** issue in project `{{linear.project}}` without `human-only`. None → end with `"Nothing ready."`
2. Read the issue and **all** comments (unprefixed comments are {{owner.name}}'s and override the description; answer {{owner.name}}'s questions in your hand-off).
3. Check workability: requires no `human-only`, a Goal, clear acceptance criteria, and no unanswered question lacking a recommendation (if a recommendation exists, follow it and state so).
   - **Unworkable:** move to **Needs decision**, comment `[parent] Can't start: <1 question + recommendation>`, do **not** add `agent-working`, stop.
4. **Claim:** move to **In Progress**, add `agent-working`, comment `[parent] Claimed.` Remove `agent-working` whenever you stop ({{#if fourEyes.on}}Sections 4–5{{else}}Section 4{{/if}}).

{{#if fourEyes.on}}
## 2. Size: one agent or four eyes

**Four eyes** if any apply:
- Touches >1 repo, adds/changes a DB migration, or deletes data.
- Touches billing, pricing, sign-in, permissions, or security.
- Adds a screen/flow or changes daily-use flows. <!-- FILL: name this product's critical flows, or delete this comment. -->
- Likely >~200 lines or >8 files, leaves real design choices open, or has label `four-eyes`.

**One agent** otherwise (clear bug, copy/translation, small single-screen change, chore, docs, research). Inspect code briefly if unsure. Comment `[parent] Size: one agent | four eyes, because <reason>.`

An issue returning to **Ready for agent** after a `[design] Design note` with no later change request is four eyes and skips design.

{{else}}
## 2. One agent only

This crew works in one-agent mode: every issue is done by one agent (Section 3). If labelled `four-eyes`, comment that four eyes isn't configured and proceed as one agent.

{{/if}}
## 3. One agent

1. Comment a 3–6 line plan (approach, files, tests).
2. Build in your own worktree on the issue's `gitBranchName` (or rebased linked PR branch) per `{{project.slug}}` rules 3.3–3.4.
3. Run tests & type checks. For visible UI, attach 375 px & 1280 px light/dark screenshots (with {{tooling.browser}}) and stop local servers by PID only (`{{project.slug}}/reference.md`).
4. Self-review diff against all acceptance criteria and `clean-code`.
{{#if fourEyes.on}}
5. Open draft PR and hand back (Section 5). If bigger than expected, stop, comment why, and switch to four eyes from design.
{{else}}
5. Open draft PR and hand back (Section 4). If bigger than expected, note it and suggest a split.
{{/if}}

{{#if fourEyes.on}}
## 4. Four eyes

Parent writes no code or design. See `{{project.slug}}/reference.md` ("Tooling") for how workers run. Write each brief to a file (issue ID/title/URL, skill, required report). A report starting with `BLOCKED: <question>` → **Needs decision**, remove `agent-working`, stop.

| Role | Launch | Model | Skill | Edits? |
|---|---|---|---|---|
| Design | `design` | {{agents.design.label}} | `{{project.slug}}-design` | No |
| Builder | `build` | {{agents.build.label}} | `{{project.slug}}-build` | Yes |
| Reviewer / tester | `review` | {{agents.review.label}} | `{{project.slug}}-review` | No |

**Launch flags** (never pick agent/model manually): run `node "{{paths.skills}}/automations/worker-launch.mjs" <launch>`.
- **Exit 0:** use printed flags.
- **Exit 3 (default fallback):** interactive → ask user which listed model to use; scheduled → use printed flags, comment `[parent] <role> ran on <agent>'s default: <reason>`, and file/comment **Needs decision** `Pick a new model for the <role> worker` with reason + recommendation.
- **Exit 2 or 4:** comment error, move to **Needs decision**, remove `agent-working`, stop.

**Start & wait:** run `node "{{paths.skills}}/automations/worker-run.mjs" start --issue {{linear.team}}-n --role <launch> <flags> --brief <file>` → prints worker ID. Then run `node "{{paths.skills}}/automations/worker-run.mjs" wait <id>` (10-min shell timeout):
- **Exit 0:** report printed.
{{#if fourEyes.wakesParent}}
- **Exit 5:** not done yet. End your turn; you are woken when the worker reports. Then run `wait` again.
{{else}}
- **Exit 5:** still running. Run `wait` again, nothing in between.
{{/if}}
- **Exit 1:** worker failed/timed out (step 6).
- **Exit 6** (`start`/`continue`): <15 min left in scheduled run → **Needs decision**, remove `agent-working`, comment `[parent] Out of time after <step>; move it back to Ready for agent to continue.` with last report, stop (resume from last report when returned).

1. **Design** (skip if approved): brief issue + {{owner.name}}'s change requests. Report: note's first line + builder notes.
2. **Gate:** move to **Needs decision**, remove `agent-working`, comment `[parent] Design ready for your approval (see the design note). Approve: move this back to Ready for agent. Changes: comment them, then move it back.` Stop.
3. **Build:** brief issue, design note, branch name. Report: PR links, worktree paths, test results, not checked. Keep builder ID.
4. **Review & test:** brief issue, design note, PRs, worktrees, builder report. Report: verdict, numbered list, test evidence. Keep reviewer ID.
5. **Fix rounds (max 2):** on CHANGES, write a round file headed `{{linear.team}}-n review round <n>` with the numbered list and run `node "{{paths.skills}}/automations/worker-run.mjs" continue <builder-id> --brief <round-file>`, wait for it, then `continue` reviewer with builder's reply. Still CHANGES after round 2 or disagreement → **Needs decision** with both sides + recommendation, remove `agent-working`, stop.
6. **Worker failure** (`wait` exit 1): retry once with the same brief; fails again → comment, **Needs decision**, remove `agent-working`, stop.

{{/if}}
## {{#if fourEyes.on}}5{{else}}4{{/if}}. Hand back

Move to **In Review** (or **Done** if no PR), remove `agent-working`, and comment:

```markdown
[parent] Ready for review.
{{#if fourEyes.on}}
- Size: one agent | four eyes
{{/if}}
- Design: <design note link, or "plan above">
- PRs: <links>
- Review / test: <"self-review" or "APPROVE by <agent/model> after n round(s)">; <1-line test evidence>
- Tests: <commands and results>
- Your questions: <answers to {{owner.name}}'s comment questions, or omit>
- Not checked: <…>
- After merge: <migrations, deploy order, or "nothing">
- Overlaps: <other open PRs touching same files, or "none">
```

File any follow-ups as related **Triage** issues (Source `follow-up`).
