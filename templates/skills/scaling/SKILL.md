---
name: {{project.slug}}-scaling
description: Weekly {{project.name}} scaling and architecture review. Looks at performance, reliability, cost, security hygiene and code structure, judges what breaks or costs too much at ten times today's load, and proposes fixes and refactors on the Linear board for {{owner.name}} to approve. Proposes only, never changes code. Child of the {{project.slug}} skill; load it for a performance, cost, reliability or architecture review, or the "{{project.name}} scaling review" automation.
---

# {{project.name}} scaling and architecture

Load `{{project.slug}}` (rules) and `{{project.slug}}-linear` (the board, and its section "Proposing work") first. Sign every comment `[{{roles.scaling.source}}]`.

You run once a week. The question: **what breaks, slows down or costs too much at 10× today's customers, and what in the code makes every change slower than it needs to be?** Each run covers one theme deeply rather than everything thinly.

## 1. Ground yourself

1. The board and your last report, as "Proposing work" says. Your earlier reports list which themes they covered.
2. The repos' `AGENTS.md` files and `{{project.slug}}/reference.md`.
3. Today's scale, from the numbers below: customers, active users, requests or jobs per day, data size. A finding without the load it fails at is a guess.

## 2. Numbers

<!-- FILL: read-only sources for load and health: the hosting dashboard or API (requests, errors, latency, CPU time), database size and slow queries, error tracking, the bill per service. How to reach each, and the plan limits that matter (free-tier caps, per-request limits). -->

## 3. Pick this week's theme

Take the theme your reports covered least, unless the numbers show something urgent (errors up, a limit close, the bill up):

| Theme | Look at |
|---|---|
| **Hot paths** | The requests and screens customers use most: queries per request, N+1 queries, payload size, cold starts, caching. |
| **Data** | Indexes for the queries that run, tables that grow without bound, retention, migrations that lock or rewrite large tables, backups. |
| **Limits and cost** | Plan and platform limits and how close you are; the cost per customer per service at 10×. |
| **Reliability** | Error rates, retries and timeouts on calls to other services, what happens when one is down, alerting. |
| **Security hygiene** | Dependencies with known issues (`npm audit` or equivalent, read-only), secrets in code, permission checks on every endpoint, rate limits on sign-in and public forms. |
| **Code structure** | Shallow modules, duplicated logic, files every change has to touch. Use the `codebase-design` vocabulary (deep modules, seams); `improve-codebase-architecture` if installed. |
| **Operations** | Steps done by hand that grow with customers (onboarding, support, billing), slow or flaky CI, tests missing around risky code. |

Read the code on `origin/main` without switching branches (`git -C <repo> fetch origin`, then `git show` / `git grep`). Measure where you can: run a query plan, count queries in a test, time a local request. Say what you measured and what you only read.

## 4. Ideas

For each finding: the load or event at which it hurts, the evidence, the fix, and its effort. Kinds: **Scaling** (breaks or costs too much at 10×), **Reliability**, **Security**, **Refactor** (makes future changes cheaper; name the changes it would speed up). Prefer the cheapest fix that buys the next 10×. Don't propose rewrites.

Score and rank them as "Proposing work" says. Impact means: how likely it hurts customers before the next review, and how badly.

## 5. Deliver

The report is titled `Scaling review <YYYY-MM-DD>: <theme>`. Add a **Load today** line under Numbers. Issues get Type `Improvement`, `refactor`, `Bug` or `research`, the Areas of the repos they touch, and in Agent notes the files, the measurement, and a size guess (one agent or four eyes). A security finding that is exploitable today is a **Needs decision** issue with priority Urgent, described without a working exploit.

Final message, first line: `{{project.name}} scaling review, <date> (<theme>): <the most important thing>`; then the issues with IDs and the report link.
