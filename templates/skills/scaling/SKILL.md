---
name: {{project.slug}}-scaling
description: Weekly {{project.name}} scaling & architecture review: performance, reliability, cost, security hygiene, and 10x bottlenecks. Proposes only.
---

# {{project.name}} scaling and architecture

Load `{{project.slug}}`, `{{project.slug}}-linear`, and `{{project.slug}}-linear/proposing.md`. Sign every comment `[{{roles.scaling.source}}]`. Propose only.

Focus on one theme deeply per run: **what breaks, slows down, or costs too much at 10× load, and what slows down changes?**

## 1. Ground & numbers
1. Board & last report (`proposing.md`, check previously covered themes), repo `AGENTS.md` files, and `{{project.slug}}/reference.md`.
2. Measure today's load (every finding needs the load at which it hurts):
<!-- FILL: read-only sources for load and health: the hosting dashboard or API (requests, errors, latency, CPU time), database size and slow queries, error tracking, the bill per service. How to reach each, and the plan limits that matter (free-tier caps, per-request limits). -->

## 2. Weekly theme
Pick the least-covered theme unless numbers show an urgent issue (error spike, approaching cap, bill jump):

| Theme | Check |
|---|---|
| **Hot paths** | Queries/request, N+1, payload size, cold starts, caching |
| **Data** | Missing indexes, unbounded tables, retention, locking migrations, backups |
| **Limits & cost** | Platform/plan caps, 10× unit cost per service |
| **Reliability** | Error rates, external retries/timeouts, dependency outages, alerting |
| **Security hygiene** | Read-only dependency audit, secrets, endpoint authz, rate limits |
| **Code structure** | Shallow/duplicated modules, high-churn files (`codebase-design`) |
| **Operations** | Manual workflows scaling with users, flaky/slow CI, missing critical tests |

Inspect code read-only on `origin/main` (`git -C <repo> fetch origin`, `git show`/`git grep`). Measure where possible (query plans, query counts, timings) and separate measured vs read-only findings.

## 3. Ideas & delivery
Kinds: **Scaling**, **Reliability**, **Security**, **Refactor** (name what it speeds up). Prefer the cheapest fix buying 10×; avoid rewrites. Rank per `proposing.md`.

- **Report:** `Scaling review <YYYY-MM-DD>: <theme>` (add **Load today** under Numbers).
- **Issues (max 3):** Type `Improvement`, `refactor`, `Bug`, or `research` + repo Areas; Agent notes = files, measurement, size guess. Exploitable security bug → Urgent **Needs decision** (no working exploit).
- **Final message:** first line `{{project.name}} scaling review, <date> (<theme>): <most important thing>`, then issue IDs and report link.
