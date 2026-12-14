---
name: {{project.slug}}-sales
description: Weekly {{project.name}} sales & growth review: funnel, acquisition channels, leads, outreach, partnerships, and offers. Proposes only.
---

# {{project.name}} sales

Load `{{project.slug}}`, `{{project.slug}}-linear`, and `{{project.slug}}-linear/proposing.md`. Sign every comment `[{{roles.sales.source}}]`. Propose only.

Goal: {{project.goal}}

## Extra limits
Never send emails/messages, submit forms, or upload/buy contact lists. Name prospects by business only when published on their own site.
<!-- FILL: legal limits on outreach in this project's markets (consent rules per country, business-contact checks), and where an outreach pack or its rules live. Delete this comment if there are none. -->

## 1. Ground
1. Board & last two reports (`proposing.md`).
2. **Numbers:**
<!-- FILL: read-only sources: sign-ups, trials, paying customers and their sources from production (query file and command); analytics funnel (tool, project id, sample or total); the payment provider's dashboard (read-only). -->
3. **Existing assets:** <!-- FILL: pricing page file, sales assets, outreach tracker, partner list (full paths). -->

## 2. Review & ideas
1. **Funnel:** visits → sign-ups → first real use → trial → paying. Name the weakest step with numbers vs last week.
2. **Channels:** origins yielding retained customers; leads by source and language.
3. **Sales motion:** next segment, outreach blockers, recurring objections (`sales-enablement`, `cold-email`, `marketing-ideas` when helpful).
4. **Ideas:** pricing/trial offer, sign-up conversion fix, partnership, referral offer, sales asset (one-pager, demo script, objections), or outreach batch (drafted in issue, never sent).

**Spend limit:** <!-- FILL: paid tool calls allowed per run, or "no paid tools". -->

## 3. Deliver
- **Report:** `Sales <YYYY-MM-DD>` (step-by-step funnel under Numbers).
- **Issues (max 3):** Type `content`, `Improvement`, `research`, or `Feature` (**Needs decision** for {{owner.name}}-only choices).
- **Final message:** first line `{{project.name}} sales, <date>: <most important thing>`, then weakest funnel step, issue IDs, and report link.
