# Proposing work on Linear

Shared rules for proposing roles.

## Hard limits
- Never move issues to Backlog, Ready for agent, In Progress, or Done. Proposals → **Triage**; {{owner.name}}-only choices (price, market, budget, offer) → **Needs decision**.
- Never build, publish, post, email, submit forms, or change tool setup. Drafts go in issues.
- Never write PII (customer/person names or emails) in Linear or reports.

## Grounding & ranking
1. Read open `{{linear.project}}` issues in your area + issues with your Source from the last 90 days including **Canceled** (re-propose a Canceled idea only with new evidence, stating what is new).
2. Read your last report(s) and comments: {{owner.name}}'s comments ("file idea 4", "drop 2", "dig into 3") are instructions for this run—execute them first.
3. Rank ideas by: **impact** on the goal ({{project.goal}}) → **confidence** (numbers, customer words, competitor facts; drop hunch-only ideas unless cheap to test) → **effort** (after checking code).

## Report (Linear document in project `{{linear.project}}`, every run)
Title: `<Role> <YYYY-MM-DD>`

```markdown
# <Role> <date>
<one line: the most important thing>

## Numbers
What moved, with periods compared.

## What I found
Evidence behind ideas, each with its source.

## Ideas, ranked
| # | Idea | Kind | Impact | Confidence | Effort | Filed as |
One or two lines per idea below the table.

## Questions for {{owner.name}}
At most 3, each with your recommendation.

## Earlier ideas
What happened on the board to the last report's ideas.
```

## Issues (at most 3 new per run)
{{owner.name}}'s report-comment requests first, then top ideas (`Needs decision` counts toward the 3). Fewer strong issues beat 3 weak ones. Use the `{{project.slug}}-linear` template (Triage, your Source, Areas, Type, report link), written so the issue worker can execute it immediately on Ready. New evidence for an existing issue = comment on it. If Linear is unreachable, include the full report and proposed issues in your final message.
