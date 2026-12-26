# Automations & workers

Scheduled jobs are **optional** (any role can also run on-demand). Each job runs in `project.root`, or where its `workspace` says (a repo's checkout, or a new worktree of it each run), with a minimal prompt pointing at `<slug>`, the board skill, and its role skill—editing a skill updates the job with zero scheduler changes.

## Preview schedules
Issue work and PR hygiene run on demand. Only set a nonempty schedule for either role when the owner explicitly requests it. For existing crews, review schedules with the owner during upgrades. Changing the config leaves existing registrations untouched.

```bash
node <this-skill>/scripts/automations.mjs <skills>/crew.json         # read-only plan + existing jobs
node <this-skill>/scripts/automations.mjs <skills>/crew.json --json  # machine-readable specs for any scheduler
```

The agreed `tooling.scheduler.create` command is previewed only; for any other scheduler, write its registration on the fly from the `--json` specs (`schedule`, `cron`, `timezone`, `workingDirectory`, and `command`, or `prompt` when the crew has no `run-job.mjs`). The owner reviews the command, working directory and time zone and handles registration separately. The planner has no write mode and doesn't list registered jobs: in mode D, use the agreed `list` or `history`.

*Note:* many schedulers use the machine's local time (the planner notes when `project.timezone` differs). Precheck (`ready-check.mjs`) asks the board with the two commands agreed in `tooling.precheck`, started through the machine layer ([board-setup.md](board-setup.md)). Never commit its credentials.

## Runtime scripts (`<skills>/automations/`)
- `platform.mjs`: the machine layer, generated for this machine ([platform.md](platform.md)). Every script below that starts a program loads it in its `main()` and refuses one written for another `osType`.
- `run-job.mjs <skill> --name "<job>" [--precheck] [--dry-run] [--workdir <folder>] [--new-worktree-from <ref>]` (rendered when jobs start through it: by hand, or a `create` command with `{command}`): enforces single-instance lock, syncs checkouts (`sync-skills.mjs`, in parallel; with `--precheck`, `ready-check.mjs` asks the board first and syncs only the skills checkout when work is ready), with `--new-worktree-from` fetches `origin` and adds a worktree `<worktreesDir>/<skill>-<yyyymmdd-hhmm>` on branch `crew/<skill>/<yyyymmdd-hhmm>`, launches agent in that folder (else `--workdir`, else `project.root`) with `CREW_JOB_TIMEOUT_MINUTES` (default 180) and `CREW_JOB_DEADLINE`, logs to `~/.project-crew/logs/<slug>/<skill>/`. After a run with `--new-worktree-from` it removes that job's `crew/<skill>/<yyyymmdd-hhmm>` worktrees and branches, this run's and earlier ones, except those with changed or new files or with commits on no remote branch; it unlinks an ignored link (a linked `node_modules`) in a worktree before removing it, so the folder the link points to is never emptied.
- `worker.mjs run|wait|continue`: unified four-eyes worker CLI wrapping `worker-launch.mjs` (model check + 1d cache) and `worker-run.mjs` (`run` or `background` shape, 60-min default timeout, stops 5m before `CREW_JOB_DEADLINE`, refuses with <15m left). Outputs structured JSON `{ status, id, report, fallback?, note? }`.
- Exit codes and variables (named in each script: `PRECHECK_EXIT`, `EXIT`, `LAUNCH_EXIT`, `WORKER_EXIT`):
  - `ready-check.mjs`: 0 work is ready, 1 skip, 2 error. `MAX_ISSUES` overrides `roles.implementation.maxIssues`; `CREW_PRECHECK_TIMEOUT_SECONDS` (default 45) limits each command. A crashed run leaves `agent-working` on its issue, which blocks new runs until the owner removes the label: that is on purpose.
  - `run-job.mjs`: the agent's exit code, 0 for a skipped run, 1 when the agent ran past its time limit or the new worktree can't be made, 2 when the precheck fails or the machine layer can't be used. `CREW_LOGS_DIR` overrides `~/.project-crew/logs`.
  - `worker-launch.mjs <design|build|review|automation>`: 0 prints the flags as chosen, 3 prints them without a model (or its effort) that no longer works, 4 the agent's program isn't found, 2 the agent can't be used. `CREW_PROBE_TIMEOUT_SECONDS` (default 120) limits one check run.
  - `worker-run.mjs start|wait|continue`: 0 done, 1 failed or past its time limit, 2 usage, 5 not done yet, 6 too little time left to start. `CREW_WORKER_TIMEOUT_MINUTES` (default 60) and `CREW_WORKERS_DIR` (default `~/.project-crew/workers`).
  - The crew's own `tooling.workers.status` command (shape `background`) answers with its exit code: 0 the worker is done and stdout is its report, 5 not done yet, 7 the runner can't be reached and the last stdout line says why, anything else the worker failed. Use 7 whenever the answer says nothing about the worker itself, such as while the runner restarts: a failure is saved for good, but on 7, or with no answer in 2 minutes, `wait` keeps asking for up to 7 minutes (or `--minutes`) and then exits 5 with the reason.
- Unattended permissions must be configured up front by the owner (scoped allow-list in agent settings recommended over broad flags).
- A job that runs in a repo or a fresh worktree, or that delivers something besides proposals and PRs (a report, a published draft), is a custom role with `workspace` and `delivers`, not a hand-made job. The `--json` spec carries `workingDirectory` and `newWorktreeFrom` for schedulers that start an agent themselves.
- Jobs still made by hand outside `crew.json` register their Source label via `board.extraSources` so labels and board docs stay in sync.
