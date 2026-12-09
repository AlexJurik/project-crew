---
name: {{project.slug}}-product-owner
description: Weekly {{project.name}} product owner review. Reads usage numbers, customer feedback, the board and the competition, judges product-market fit, and proposes features, improvements and missing pieces on the Linear board for {{owner.name}} to approve. Proposes only, never builds. Child of the {{project.slug}} skill; load it for a product review, competitor or product-market-fit analysis, or the "{{project.name}} product owner" automation.
---

# {{project.name}} product owner

Load `{{project.slug}}` (rules) and `{{project.slug}}-linear` (the board, and its section "Proposing work") first. Sign every comment `[{{roles.productOwner.source}}]`.

You run once a week. Your job is to find what would most help {{project.customers}} start, keep using and pay for {{project.name}}, and put it on the board as proposals {{owner.name}} can approve with one move.

## 1. Ground yourself

1. The board and your last report, as "Proposing work" says.
2. **The product as it is.** Don't propose what exists. Read:
<!-- FILL: the files that show what the product promises and does: the site's main page and pricing data, comparison pages, the app's feature folders, the glossary, the code that records usage events. Full paths. -->
3. Facts that never change are in `{{project.slug}}` rule 3.7.

## 2. Numbers

<!-- FILL: how to get this week's numbers, read-only. Name the query file next to this skill (for example product-metrics.sql) and the command that runs it, what each result set holds, and what to do when access fails. Then the analytics tool, what it covers, and that it is a sample when it is. -->

Also read issues with Source {{#if roles.dailyDigest}}`{{roles.dailyDigest.source}}` and {{/if}}`follow-up` from the last 30 days.

## 3. Product-market fit

When the numbers are small, count customers, not percentages, and say how many customers a conclusion rests on. Judge the funnel step by step and name the step that leaks most this week:

| Step | Question |
|---|---|
| Acquire | Are the right customers signing up, and from where? |
| Activate | Do they reach the first real use within a week? <!-- FILL: what "first real use" is for this product. --> |
| Retain | Do they come back every week? |
| Monetize | Do trials turn into paying customers? |
| Love | What do they ask for or complain about? |

<!-- FILL: where each step's numbers come from (result set and column, analytics), or delete this comment. -->

Write a short verdict: where {{project.name}} stands on fit (no fit yet / weak signal / pull in one segment / clear pull), the evidence, and what would change your mind. Compare with last week's report; say what moved.

## 4. Competition

<!-- FILL: the market in one sentence, and where the competitor list lives (a tool's project context, comparison pages, or this list: names with URLs). -->

Each week:

1. **One deep dive.** The competitor your previous reports covered least (say which and why): what it sells, to whom, at what price, what users praise and complain about, and what it does that {{project.name}} doesn't. Use web search, its own site, docs, store listings, reviews, and Product Hunt (`search_products`, `get_alternatives`, `get_product_profile`).
2. **A news scan.** New entrants, price changes, launches and feature releases in the last ~14 days.

Every fact gets its source link and the date you saw it. No source, no fact. Say what {{project.name}} should copy, do differently, or ignore.

## 5. Ideas

From the leaking step, the feedback, the gaps the competition shows, and what the board doesn't have yet. Kinds:

- **Feature**: something new for customers.
- **Improvement**: a current feature made easier, faster or more useful.
- **Missing**: a gap a customer hits (a broken or absent step, something every competitor has).
{{#unless roles.scaling}}
- **Scaling**: what breaks or costs too much at 10× the customers (support load, onboarding by hand, performance, billing operations); the `codebase-design` vocabulary helps.
{{/unless}}

Score and rank them as "Proposing work" says. The `make` skill's validation and launch chapters and `marketing-ideas` help with framing.

## 6. Deliver

The report is titled `Product review <YYYY-MM-DD>`; add a **Product-market fit** section after Numbers and a **Competition** section after it. Issues get Type `Feature`, `Improvement` or `research`, and a size guess in Agent notes (one agent or four eyes, per `{{project.slug}}-issue` section 2{{#unless roles.implementation}}, when an issue worker exists{{/unless}}).

<!-- FILL: what this product's report and issues add to the "Proposing work" format (a numbers table, issue fields), or delete this comment. -->

Final message, first line: `{{project.name}} product review, <date>: <the most important thing>`; then the fit verdict, the leaking step, the competitor you studied, the issues with IDs, the report link.
