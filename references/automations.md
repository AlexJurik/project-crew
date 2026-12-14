# Automations & workers

Every scheduled job runs in `project.root` with a minimal prompt pointing at `<slug>`, `<slug>-linear`, and its role skill—editing a skill updates the job with zero scheduler changes.

## Schedulers (`tooling.scheduler`)

| Config | Behavior |
|---|---|
| `builtIn: "cron"` | `automations.mjs --apply` writes `# project-crew: <name>` + commented-out crontab line (switched off); RRULEs convert to cron. |
| `builtIn: "windows-task"` | Creates disabled Task Scheduler task `\project-crew\<name>` (runs while logged on, no overlap). |
| `create` (+ `list`) agreed | Calls agreed `create` command per job (switched off). |
| Only `label` / omitted | `--json` prints job specs to configure by hand or run manually. |

*Note:* OS schedulers use machine local time (script warns if `project.timezone` differs). Precheck (`ready-check.mjs`) reads `LINEAR_API_KEY` or `~/.project-crew/linear-api-key` (never commit keys).

## Commands
```bash
node <this-skill>/scripts/automations.mjs <skills>/crew.json            # dry-run plan + existing jobs
node <this-skill>/scripts/automations.mjs <skills>/crew.json --apply    # create missing jobs (switched off)
node <this-skill>/scripts/automations.mjs <skills>/crew.json --json     # machine-readable specs
```
Skips existing job names; never edits/deletes. Switch jobs on only with owner confirmation (`crontab -e`, `schtasks /Change /TN "\project-crew\<name>" /ENABLE`, or scheduler UI).

## Runtime scripts (`<skills>/automations/`)
- `run-job.mjs <skill> --name "<job>" [--precheck] [--dry-run]`: enforces single-instance lock, syncs checkouts (`sync-skills.mjs` or `ready-check.mjs`), launches agent with `CREW_JOB_TIMEOUT_MINUTES` (default 180) and `CREW_JOB_DEADLINE`, logs to `~/.project-crew/logs/<slug>/<skill>/`.
- `worker.mjs run|wait|continue`: unified four-eyes worker CLI wrapping `worker-launch.mjs` (model check + 1d cache) and `worker-run.mjs` (`run` or `background` shape, 60-min default timeout, stops 5m before `CREW_JOB_DEADLINE`, refuses with <15m left). Always outputs structured JSON `{ status, id, report, fallback?, note? }`.
- Unattended permissions must be configured up front (allow-list in agent settings recommended, or explicit `agents.<role>.args`).
- Hand-made jobs outside `crew.json` register their Source label via `linear.extraSources` so labels and Linear docs stay in sync.
