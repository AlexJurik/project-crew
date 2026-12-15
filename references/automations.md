# Automations & workers

Scheduled jobs are **optional** (any role can also run on-demand). Each job runs in `project.root` with a minimal prompt pointing at `<slug>`, `<slug>-linear`, and its role skill—editing a skill updates the job with zero scheduler changes.

## Preview schedules
Issue work and PR hygiene run on demand. Only set a nonempty schedule for either role when the owner explicitly requests it. For existing crews, review schedules with the owner during upgrades. Changing the config leaves existing registrations untouched.

```bash
node <this-skill>/scripts/automations.mjs <skills>/crew.json         # read-only plan + existing jobs
node <this-skill>/scripts/automations.mjs <skills>/crew.json --json  # machine-readable specs for any scheduler
```

The planner can query existing built-in jobs by name. Custom scheduler commands are previewed only. The owner reviews the command, working directory and time zone and handles registration separately. The planner has no write mode.

*Note:* OS schedulers use machine local time (script warns if `project.timezone` differs). Precheck (`ready-check.mjs`) reads `LINEAR_API_KEY` or `~/.project-crew/linear-api-key` (never commit keys).

## Runtime scripts (`<skills>/automations/`)
- `run-job.mjs <skill> --name "<job>" [--precheck] [--dry-run]`: enforces single-instance lock, syncs checkouts (`sync-skills.mjs` or `ready-check.mjs`), launches agent with `CREW_JOB_TIMEOUT_MINUTES` (default 180) and `CREW_JOB_DEADLINE`, logs to `~/.project-crew/logs/<slug>/<skill>/`.
- `worker.mjs run|wait|continue`: unified four-eyes worker CLI wrapping `worker-launch.mjs` (model check + 1d cache) and `worker-run.mjs` (`run` or `background` shape, 60-min default timeout, stops 5m before `CREW_JOB_DEADLINE`, refuses with <15m left). Outputs structured JSON `{ status, id, report, fallback?, note? }`.
- Unattended permissions must be configured up front by the owner (scoped allow-list in agent settings recommended over broad flags).
- Hand-made jobs outside `crew.json` register their Source label via `linear.extraSources` so labels and Linear docs stay in sync.
