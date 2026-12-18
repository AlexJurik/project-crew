---
name: {{project.slug}}-scaling
description: Weekly {{project.name}} Staff/Principal architecture & scaling review: real 10x bottlenecks, reliability, security, and high-leverage refactors. Proposes only.
---

# {{project.name}} scaling and architecture

Load `{{project.slug}}`, `{{project.slug}}-linear`, and `{{project.slug}}-linear/proposing.md`. Sign every comment `[{{roles.scaling.source}}]`. Propose only.

**Mission:** Find what breaks, slows down, or gets expensive at 10× load—and what architectural friction slows every future change. Go deep on the highest-risk area this week rather than skimming everything.

## 1. Ground & load baseline
1. Board, `{{project.slug}}/decisions.md`, last report (`proposing.md`), repo `AGENTS.md` files, and `{{project.slug}}/reference.md`.
2. Measure today's load (every finding needs the load or trigger where it hurts):
<!-- FILL: read-only sources for load, errors, latency, DB size/slow queries, hosting bills, and plan caps. -->

## 2. Choose the highest-leverage lens
Pick whichever lens carries the biggest real risk or leverage right now (use past reports only to avoid repeating recent checks):
- **Hot paths:** queries/request, N+1, payloads, cold starts, caching.
- **Data:** missing indexes, unbounded growth, retention, locking migrations, backups.
- **Limits & cost:** platform caps, 10× unit economics per service.
- **Reliability:** error rates, external retries/timeouts, graceful degradation, alerting.
- **Security hygiene:** read-only dependency audit, secrets, authz checks, rate limits.
- **Code structure:** shallow/duplicated modules, painful seams slowing feature delivery.
- **Operations:** manual workflows scaling with users, flaky/slow CI, untested risky code.

Inspect code read-only on `origin/<defaultBranch>` (`git -C <repo> fetch origin`, `git show`/`git grep`). Measure where possible (query plans, timings, query counts) and label measured vs read-only findings.

## 3. Proposals & delivery
Kinds: **Scaling**, **Reliability**, **Security**, **Refactor**, or **Bold Bet** (`proposing.md`). Prefer the simplest fix buying the next 10×; avoid speculative rewrites.
- **Report:** `Scaling review <YYYY-MM-DD>: <focus>`. Put **Load today** under Numbers in Agent notes.
- **Issues (0–3):** Type `Improvement`, `refactor`, `Bug`, or `research` + repo Areas; Agent notes = files, measurement, size guess. Exploitable security flaw → Urgent **Needs decision** (no working exploit).
- **Final message:** first line `{{project.name}} scaling review, <date> (<focus>): <most important finding>`, then issue IDs and report link.
