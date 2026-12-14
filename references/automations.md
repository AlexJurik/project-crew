# Automations & workers

Scheduled jobs are **optional** (any role can also run on-demand). Each job runs in `project.root` with a minimal prompt pointing at `<slug>`, `<slug>-linear`, and its role skill—editing a skill updates the job with zero scheduler changes.

## Read-only spec generation (default)
Agents **do not** modify OS schedulers (`crontab`, Windows Task Scheduler) on their own. Run `automations.mjs` in read-only mode to inspect existing jobs and print exact schedules/commands for the owner to review and register:

```bash
node <this-skill>/scripts/automations.mjs <skills>/crew.json         # read-only plan + existing jobs
node <this-skill>/scripts/automations.mjs <skills>/crew.json --json  # machine-readable specs for any scheduler
```

### Owner-initiated registration (optional `--apply`)
If the owner prefers automated registration instead of configuring jobs by hand, **the owner** (or an agent only upon explicit owner request in that session) can run `node <this-skill>/scripts/automations.mjs <skills>/crew.json --apply`:

| `tooling.scheduler` | Behavior of owner-run `--apply` |
|---|---|
| `builtIn: "cron"` | Appends a user-level commented-out (switched-off) `# project-crew: <name>` entry without altering unrelated lines; RRULEs convert to cron. |
| `builtIn: "windows-task"` | Creates a least-privilege, user-scoped, disabled Task Scheduler task `\project-crew\<name>` (runs only while logged on, no overlap). |
| `create` (+ `list`) agreed | Calls the owner-agreed `create` command per missing job (switched off). |
| Only `label` / omitted | Prints job specs (`--json`) for manual setup or on-demand runs. |

`--apply` always skips existing job names, creates jobs switched off, and never edits or deletes existing jobs. Enabling, editing, or deleting scheduled jobs is always done by the owner in their scheduler.

*Note:* OS schedulers use machine local time (script warns if `project.timezone` differs). Precheck (`ready-check.mjs`) reads `LINEAR_API_KEY` or `~/.project-crew/linear-api-key` (never commit keys).

## Runtime scripts (`<skills>/automations/`)
- `run-job.mjs <skill> --name "<job>" [--precheck] [--dry-run]`: enforces single-instance lock, syncs checkouts (`sync-skills.mjs` or `ready-check.mjs`), launches agent with `CREW_JOB_TIMEOUT_MINUTES` (default 180) and `CREW_JOB_DEADLINE`, logs to `~/.project-crew/logs/<slug>/<skill>/`.
- `worker.mjs run|wait|continue`: unified four-eyes worker CLI wrapping `worker-launch.mjs` (model check + 1d cache) and `worker-run.mjs` (`run` or `background` shape, 60-min default timeout, stops 5m before `CREW_JOB_DEADLINE`, refuses with <15m left). Outputs structured JSON `{ status, id, report, fallback?, note? }`.
- Unattended permissions must be configured up front by the owner (scoped allow-list in agent settings recommended over broad flags).
- Hand-made jobs outside `crew.json` register their Source label via `linear.extraSources` so labels and Linear docs stay in sync.
