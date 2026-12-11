---
name: {{project.slug}}-issue
description: Work one {{project.name}} Linear issue from Ready for agent to a hand-off. First size it; a small issue is done by one agent with its own tools, a large one runs four eyes (design, builder and reviewer/tester as Orca workers on the models {{owner.name}} chose, with {{owner.name}} approving the design). Child of the {{project.slug}} skill; load it when a prompt names a {{linear.team}} issue to work, says "pick up", or comes from the "{{project.name}} issue worker" automation.
---

# Working a {{project.name}} issue

Load `{{project.slug}}` (rules, section 3) and `{{project.slug}}-linear` (the board) first. Comments you write start with `[parent]`.

## 1. Choose and claim

1. If the prompt names an issue, take it. Otherwise list **Ready for agent** issues in project `{{linear.project}}` (team `{{linear.team}}` is shared: filter by project) without `human-only`, and take the highest priority (Urgent first, no priority last), oldest first. None: end with "Nothing ready." and stop.
2. Read the issue and **all** comments. A comment without a `[name]` prefix is {{owner.name}}'s. Their comments override the description: their answers settle the issue's questions, their instructions add to the task, and a question they ask is part of the task, answered in your hand-off.
3. Decide whether you can work it. You can't when it has `human-only`, has no Goal, or has no acceptance criteria that its description and {{owner.name}}'s comments make clear. Questions to {{owner.name}} that weren't answered: if the issue states a recommendation, follow it and say so in your plan; if it doesn't, you can't work it.
   - **Can't**: move it to **Needs decision** and comment `[parent] Can't start: <exactly what's missing, as one question with your recommendation>.` Don't add `agent-working`. End the run. Leaving it in Ready would make every run pick it again.
4. Claim: move it to **In Progress**, add the label `agent-working`, comment `[parent] Claimed.` The precheck counts this label and starts a run only while fewer than {{roles.implementation.maxIssues}} open issues of the project have it, so remove it whenever you stop (sections 4 and 5).

## 2. Size it: one agent or four eyes

Orchestration costs time and attention. Use it only when the issue is big enough that a second and third pair of eyes pays off.

**Four eyes** when any of these is true:

- It changes more than one repo.
- It adds or changes a database migration, or deletes data.
- It touches billing, pricing, sign-in, permissions or other security.
- It adds a new screen or flow, or changes one most customers use every day. <!-- FILL: name this product's critical flows, or delete this comment. -->
- It will likely change more than about 200 lines or 8 files.
- The issue leaves real design choices open.
- {{owner.name}} added the label `four-eyes`.

**One agent** otherwise: a bug with a clear cause, copy or translation changes, a small change on one screen, a chore, docs, an investigation or research.

When unsure, look at the code for a few minutes before deciding. Comment the decision: `[parent] Size: one agent | four eyes, because <reason>.`

An issue that comes back to Ready for agent after {{owner.name}} approved its design (a `[design] Design note` comment, then moved back with no later change request) is four eyes, and skips design.

## 3. One agent

You do the work yourself, with your own tools (your subagents may search and read for you).

1. Comment a short plan: approach, files, tests. Three to six lines.
2. Build it per `{{project.slug}}` rules 3.3 and 3.4, in your own worktree, on the issue's `gitBranchName` (or the existing PR's branch, rebased, if the issue links an open PR).
3. Run the repo's tests and type checks. For anything visible, take screenshots at 375 px and 1280 px, light and dark (Orca's browser, `orca-cli` skill), and attach them to the issue. Keep the PID of every server you start and stop only those PIDs, never by name or command-line pattern (`{{project.slug}}/reference.md`, "Local preview").
4. Review your own diff against every acceptance criterion and `clean-code` before you push.
5. Open the draft PR, then hand back (section 5). If the issue is bigger than it looked, stop building, comment why, and switch to four eyes from design.

## 4. Four eyes

You are the parent: you write no code and no design. You brief three Orca workers and pass results between them. Load Orca's `orchestration` skill. Start each worker with `orca orchestration worker-start --environment local --worktree current <launch flags> --spec-file <file> --task-title "{{linear.team}}-n <role>"`, write briefs to temp files, then **end your turn**: Orca wakes you with the result. Never poll.

| Role | Launch | Runs on ({{owner.name}}'s choice) | Skill | Changes code? |
|---|---|---|---|---|
| Design | `design` | {{agents.design.label}} | `{{project.slug}}-design` | No |
| Builder | `build` | {{agents.build.label}} | `{{project.slug}}-build` | Yes |
| Reviewer / tester | `review` | {{agents.review.label}} | `{{project.slug}}-review` | No |

**Launch flags.** Never pick an agent or a model yourself. Before starting a worker, run `node "{{paths.skills}}/automations/worker-launch.mjs" <launch>`. It checks the choice in `crew.json` against what Orca has installed and prints the flags to pass (`--agent … --model … --effort …`):

- **Exit 0**: use the flags as printed.
- **Exit 3**: the chosen model or effort is gone, and the printed flags fall back to the agent's default. When someone is watching (an interactive session), stop and ask them which model to use, offering what the script listed. In a scheduled run, use the printed flags, say so in your next comment (`[parent] <role> ran on <agent>'s default: <the script's reason>`), and file one **Needs decision** issue, `Pick a new model for the <role> worker`, with the models the script listed and your recommendation (comment on it instead if one is open).
- **Exit 4**: the agent isn't installed. Comment the script's message, move the issue to **Needs decision**, remove `agent-working`, stop.
- **Exit 2**: Orca or `crew.json` couldn't be read. Same as exit 4: comment the script's message, **Needs decision**, remove `agent-working`, stop.

Every brief names the issue (ID, title, URL), the skill to follow, and what to deliver in `worker_done`.

1. **Design** (skip it when the design was approved). Brief: the issue, {{owner.name}}'s change requests if this is a redesign. Deliver: the design note's first line and anything the builder must know.
2. **Gate.** Four-eyes designs wait for {{owner.name}}: move the issue to **Needs decision**, remove `agent-working`, comment `[parent] Design ready for your approval (see the design note). Approve: move this back to Ready for agent. Changes: comment them, then move it back.` End the run.
3. **Build.** Brief: the issue, the design note (pasted or linked), the branch name. Deliver: PR links, worktree paths, tests with results, what wasn't checked. Keep the builder's dispatch id.
4. **Review and test.** Brief: the issue, design note, PRs, worktrees, the builder's report. Deliver: APPROVE or CHANGES, the numbered list, test evidence.
5. **Fix rounds, at most 2.** CHANGES: send the list to the builder (`orca orchestration send --to dispatch:<builder> --subject "{{linear.team}}-n review round <n>" --body-file <file>`), end your turn; then send the builder's answer to the reviewer for a re-review. Still CHANGES after round 2, or builder and reviewer disagree on what the issue asks: **Needs decision** with both sides and your recommendation, remove `agent-working`, stop.
6. **Workers fail** (`lost`, `exited`, stuck): follow `orchestration` once (inspect, retry once). Fails again: comment, **Needs decision**, remove `agent-working`, stop.

## 5. Hand back

Move the issue to **In Review** (or **Done** when no PR was needed, with the result in the comment), remove `agent-working`, and comment:

```
[parent] Ready for review.
- Size: one agent | four eyes
- Design: <design note link, or "plan above">
- PRs: <links>
- Review / test: <"self-review" or "APPROVE by <the reviewer's agent and model> after n round(s)">; <one line of test evidence>
- Tests: <commands and results>
- Your questions: <answers to questions {{owner.name}} asked in comments, or leave out>
- Not checked: <…>
- After merge: <migrations, deploy order, or "nothing">
- Overlaps: <other open PRs touching the same files, or "none">
```

Follow-ups you or a worker found become **Triage** issues with Source `follow-up`, related to this one.
