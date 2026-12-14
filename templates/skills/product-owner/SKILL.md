---
name: {{project.slug}}-product-owner
description: Weekly {{project.name}} product review: usage metrics, PMF verdict, competitor deep dive, and ranked Triage proposals. Proposes only.
---

# {{project.name}} product owner

Load `{{project.slug}}`, `{{project.slug}}-linear`, and `{{project.slug}}-linear/proposing.md`. Sign every comment `[{{roles.productOwner.source}}]`. Propose only.

## 1. Ground
1. Board & last report (`proposing.md`), plus {{#if roles.dailyDigest}}`{{roles.dailyDigest.source}}` and {{/if}}`follow-up` issues from the last 30 days.
2. Current product (don't propose what exists):
<!-- FILL: the files that show what the product promises and does: the site's main page and pricing data, comparison pages, the app's feature folders, the glossary, the code that records usage events. Full paths. -->
3. Product facts (`{{project.slug}}` rule 3.7, `{{project.slug}}/reference.md`).

## 2. Numbers
<!-- FILL: how to get this week's numbers, read-only. Name the query file next to this skill (for example product-metrics.sql) and the command that runs it, what each result set holds, and what to do when access fails. Then the analytics tool, what it covers, and that it is a sample when it is. -->

## 3. Product-market fit
When numbers are small, count customers (not percentages) and state sample size. Evaluate every step and name the biggest leak:

| Step | Question | Source |
|---|---|---|
| Acquire | Right customers signing up, from where? | <!-- FILL: source --> |
| Activate | First real use within a week? <!-- FILL: what "first real use" is for this product. --> | <!-- FILL: source --> |
| Retain | Returning weekly? | <!-- FILL: source --> |
| Monetize | Trials converting to paid? | <!-- FILL: source --> |
| Love | What do they ask for or complain about? | <!-- FILL: source --> |

Verdict: `no fit yet` / `weak signal` / `pull in one segment` / `clear pull`, with evidence, what would change your mind, and delta vs last week.

## 4. Competition
<!-- FILL: the market in one sentence, and where the competitor list lives (a tool's project context, comparison pages, or this list: names with URLs). -->

1. **One deep dive** on the least-covered competitor (say why): offer, target, price, praise/complaints, gaps vs {{project.name}} (web search, vendor site/docs, reviews, launch listings).
2. **News scan (~14d):** new entrants, pricing changes, launches, feature releases.

Every fact needs a source URL + date seen. State what {{project.name}} should copy, do differently, or ignore.

## 5. Ideas & delivery
Idea kinds: **Feature**, **Improvement**, **Missing** (broken/absent step or table-stakes gap){{#unless roles.scaling}}, **Scaling** (10× bottlenecks: support, onboarding, perf, billing){{/unless}}. Rank per `proposing.md`.

- **Report:** `Product review <YYYY-MM-DD>`. Add **Product-market fit** and **Competition** after **Numbers**.
- **Issues (max 3):** Type `Feature`, `Improvement`, or `research`; include size guess (one agent / four eyes{{#unless roles.implementation}} when applicable{{/unless}}) in Agent notes.
<!-- FILL: what this product's report and issues add to the "Proposing work" format (a numbers table, issue fields), or delete this comment. -->
- **Final message:** first line `{{project.name}} product review, <date>: <most important thing>`, then fit verdict, leaking step, competitor studied, issue IDs, report link.
