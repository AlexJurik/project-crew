---
name: {{.skill}}
description: {{.title}} for {{project.name}}. {{.purpose}}
---

# {{project.name}} {{.title}}

Load `{{project.slug}}`, `{{board.skill}}`{{#if .proposesOnly}}, and `{{board.skill}}/proposing.md`{{/if}}. Sign every comment `[{{.source}}]`.

**Mission:** {{.purpose}}
{{#if .proposesOnly}}
**Mode:** Propose only (`proposing.md`).
{{else}}
{{#if .delivers}}
**Mode:** You deliver: {{.delivers}} File anything else worth acting on in Triage, Source `{{.source}}`, at most 3 new issues a run.
{{else}}
**Mode:** Autonomous execution per `{{project.slug}}` rules (own worktree, PRs, no unapproved merge or release).
{{/if}}
{{/if}}

## 1. Read first
`{{project.slug}}/reference.md` and `{{project.slug}}/decisions.md`.
<!-- FILL: this project's sources for the role: files, read-only queries, tools, board filters. -->

## 2. Judge
<!-- FILL: what good looks like in this project, the questions worth answering each run, and limits such as a spend cap. -->

## 3. Deliver
{{#if .proposesOnly}}
- **Report:** `{{.title}} <YYYY-MM-DD>` (`proposing.md`).
- **Issues:** 0–3, with evidence.
- **Final message:** the most important finding first, then issue IDs and the report link.
{{else}}
{{#if .delivers}}
{{.delivers}}
{{/if}}
<!-- FILL: the exact output and the first line of the final message. -->
{{/if}}
