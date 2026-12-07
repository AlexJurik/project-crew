---
name: {{.skill}}
description: {{.title}} for {{project.name}}. {{.purpose}} Child of the {{project.slug}} skill; load it when a prompt is about this{{#if .schedule}} or comes from the "{{.automationName}}" automation{{/if}}.
---

# {{project.name}} {{.title}}

Load `{{project.slug}}` (rules) and `{{project.slug}}-linear` (the board{{#if .proposesOnly}}, and its section "Proposing work"{{/if}}) first. Sign every comment `[{{.slug}}]`.

{{.purpose}}

{{#if .proposesOnly}}
You only propose: follow "Proposing work" in `{{project.slug}}-linear` for what you never do, the report and the issues.
{{else}}
You do the work yourself, per the `{{project.slug}}` rules: your own worktree, draft PRs, nothing merged or deployed.
{{/if}}

## 1. Ground yourself

<!-- FILL: what to read first: the board (which Areas and Sources), the last report or output, the files and data this role works from (full paths, read-only commands). -->

## 2. The work

<!-- FILL: the steps of one run, numbered. Name the skills to load for each step. Say what "done" looks like and the limits (spend, number of items, time). -->

## 3. Deliver

<!-- FILL: what the run leaves behind (a report document title, issues with which Type, a draft PR, files) and the first line of the final message. -->
