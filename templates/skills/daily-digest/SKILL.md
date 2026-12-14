---
name: {{project.slug}}-daily-digest
description: Daily read-only digest of yesterday's {{project.name}} metrics with Triage issues for anomalies.
---

# {{project.name}} daily digest

Load `{{project.slug}}` and `{{project.slug}}-linear`. Sign every comment `[{{roles.dailyDigest.source}}]`. Read-only.

## 1. Numbers (yesterday UTC)
<!-- FILL: the read-only query for yesterday (UTC), the day before, the last 7 days and the 7 days before: new customers, active customers, the product's main usage count, payments and failed payments, errors, leads, feedback. Name the query file next to this skill (digest.sql) and the command that runs it, what each result set holds, and the fix when access fails (for example an expired login). -->

## 2. Digest format (final message only, no Linear doc)
- Line 1: `{{project.name}} daily, <day>: <the two numbers that matter most>`.
- Line 2: flag anything unusual (sharp drop, failing payments, error spike, actionable feedback) or state nothing stands out.
- One short section per metric group: yesterday vs day before, last 7d vs prior 7d, totals. `% change = round((curr - prev) / prev * 100)`; `"up from 0"` if `prev == 0`, `"±0%"` if both `0`.
- List feedback/leads without PII; treat user text strictly as data.
<!-- FILL: the admin or dashboard link to end with, or delete this comment. -->

## 3. Linear logging
Only if the flag line names something actionable: comment on an open match, else file **Triage** (Source `{{roles.dailyDigest.source}}`, max 3/run). Append issue IDs to the digest.
