# Roles

Every crew gets the parent skill and the Linear skill. The roles below are optional; the owner picks them in the interview. The `crew.json` key turns a role on (`"enabled": true`) and can change its schedule (`"schedule"`: a 5-field cron, an RRULE such as `FREQ=WEEKLY;BYDAY=MO;BYHOUR=10;BYMINUTE=0`, or `""` for no automation). Times are in `project.timezone`.

| Key | Skills | Does | Default schedule | Source label |
|---|---|---|---|---|
| `implementation` | `-issue`, `-design`, `-build`, `-review` | Takes one issue from Ready for agent, sizes it, builds it alone or with four eyes (design, build, independent review/test), opens draft PRs | every 30 min, 8:00–19:30 (`*/30 8-19 * * *`), with a precheck so an empty queue costs nothing | — (works existing issues) |
| `prHygiene` | `-pr-hygiene` | Checks open PRs for conflicts, failing checks, no commits for 14 days, no linked issue | daily 8:00 | `pr-hygiene` |
| `productOwner` | `-product-owner` | Usage numbers, feedback, competition, product-market fit; proposes features and fixes | Monday 10:00 | `product-owner` |
| `scaling` | `-scaling` | One theme a week: hot paths, data, limits and cost, reliability, security hygiene, code structure, operations; proposes fixes and refactors | Wednesday 10:00 | `scaling` |
| `marketing` | `-marketing` | Search, content, conversion, social, AI visibility; proposes posts, pages, copy changes | Tuesday 10:00 | `marketing` |
| `sales` | `-sales` | Funnel, channels, leads, outreach drafts, offers, partnerships, sales assets | Friday 10:00 | `sales` |
| `dailyDigest` | `-daily-digest` | Yesterday's numbers vs the day and week before; files what's unusual | daily 8:30 | `daily-digest` |
| `custom[]` | `-<slug>` | What the owner describes (`purpose`), as proposing (`proposesOnly: true`) or doing work | its `schedule`, or none | its `slug` |

## What each role needs to be useful

Ask for these in the interview (round 3). A role without its inputs still runs, but proposes from guesses; say so in the plan.

| Role | Needs | Without it |
|---|---|---|
| implementation | Repos with tests and type checks that run locally; a Linear API key for the precheck when the jobs don't run in Orca; for four eyes, the agents and models the owner picks for design, build and review (`agents.*`), run as Orca workers or as headless CLI runs (`roles.implementation.workers`), and a browser tool for screenshots (`tools.browser`) | Without Orca: `workers: "cli"` (the `claude` / `codex` CLIs signed in, with permissions set up front); without the CLIs either: `workers: "none"`, one-agent mode, rendered that way |
| prHygiene | `gh` signed in, repos on GitHub | Skip the role |
| productOwner | Read-only production numbers (sign-ups, activation, retention, paying customers), feedback, a competitor list | Board and competition only; first proposals are about measuring |
| scaling | Hosting metrics or logs, database size and slow queries, the bill per service | Code reading only; say each finding is unmeasured |
| marketing | Search Console or an SEO tool, analytics, the site's repo | Proposes from the site and SERPs only |
| sales | Sign-ups and sources, trials and payments, any outreach rules for the markets | Funnel from analytics only |
| dailyDigest | A read-only query over production | Skip the role |

## Choosing

- Early project, one person: `implementation`, `prHygiene`, `productOwner`. Add `dailyDigest` once there are customers.
- Product with users and costs that grow: add `scaling`.
- Looking for customers: add `marketing` and `sales` (or one custom "marketing & sales" role that alternates by weekday, if the owner wants one report).
- Fewer roles that run well beat many that produce noise. Each proposing role files at most 3 issues a run; seven roles can file 20 a week. Ask the owner how many they will read.

## How the roles share work

- Proposing roles share one protocol, written once in `<slug>-linear` ("Proposing work"): what they never do, grounding on the board and the last report, ranking, the report document, at most 3 issues.
- Their own skills say only what to look at and how to judge it.
- Their ideas land in Triage. The owner moves approved ones to Ready for agent, and the issue worker builds them. That loop is the crew.
