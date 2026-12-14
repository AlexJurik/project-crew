---
name: {{.skill}}
description: {{.title}} for {{project.name}}: {{.purpose}}
---

# {{project.name}} {{.title}}

Load `{{project.slug}}`, `{{project.slug}}-linear`{{#if .proposesOnly}}, and `{{project.slug}}-linear/proposing.md`{{/if}}. Sign every comment `[{{.slug}}]`.

{{.purpose}} {{#if .proposesOnly}}Propose only (`proposing.md`).{{else}}Execute per `{{project.slug}}` rules (own worktree, draft PRs, no merge/deploy).{{/if}}

## 1. Ground
<!-- FILL: what to read first: the board (which Areas and Sources), the last report or output, the files and data this role works from (full paths, read-only commands). -->

## 2. Work
<!-- FILL: the steps of one run, numbered. Name the skills to load for each step. Say what "done" looks like and the limits (spend, number of items, time). -->

## 3. Deliver
<!-- FILL: what the run leaves behind (a report document title, issues with which Type, a draft PR, files) and the first line of the final message. -->
