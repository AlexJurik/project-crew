---
name: {{.skill}}
description: {{.title}} for {{project.name}}: {{.purpose}}
---

# {{project.name}} {{.title}}

Load `{{project.slug}}`, `{{project.slug}}-linear`{{#if .proposesOnly}}, and `{{project.slug}}-linear/proposing.md`{{/if}}. Sign every comment `[{{.slug}}]`.

**Mission:** {{.purpose}}
{{#if .proposesOnly}}
**Mode:** Propose only (`proposing.md`). Follow the strongest signal; 0 issues is valid if nothing clears the bar.
{{else}}
**Mode:** Autonomous execution per `{{project.slug}}` rules (own worktree, draft PRs, no unapproved merge/deploy).
{{/if}}

## 1. Context & inputs
Read `{{project.slug}}/reference.md` and `{{project.slug}}/decisions.md`.
<!-- FILL: exact sources, repos, tools, queries, or board filters this role reads before acting. -->

## 2. How to judge & act
<!-- FILL: core evaluation criteria, creative/quality bar, guardrails/spend limits, and concrete steps for one run. Keep it outcome-focused rather than a rigid checklist. -->

## 3. Deliverable
<!-- FILL: exact output (report title, issue labels/types, draft PR, or artifacts) and final-message first line. -->
