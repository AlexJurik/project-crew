# Automations

Scheduled roles run as jobs in the scheduler the owner agreed: `tooling.scheduler` in `crew.json` ([config.md](config.md), "Tooling"). Every job runs in the workspace root, and its prompt only points at the parent, the Linear skill and the role's skill: changing a skill changes the job, with nothing to edit in the scheduler.

| `tooling.scheduler` | Where the jobs run | `automations.mjs --apply` | Issue-worker precheck |
|---|---|---|---|
| `builtIn: "cron"` | the user's crontab (macOS, Linux) | creates them | `run-job.mjs --precheck` |
| `builtIn: "windows-task"` | Windows Task Scheduler, folder `project-crew` | creates them | `run-job.mjs --precheck` |
| `create` (and `list`) agreed | the scheduler those commands drive | runs `create` for each job | `run-job.mjs --precheck` when the job runs a command; `{precheck}` in `create` when the scheduler runs one itself |
| only `label` | the scheduler the owner names | prints what each job needs; you set them up with that scheduler's own tools | as above |
| left out | nowhere: the owner runs roles by hand | nothing | — |

The precheck (`ready-check.mjs`) asks Linear's API, with a personal API key in `LINEAR_API_KEY` or `~/.project-crew/linear-api-key` on the machine that runs it.

## Agree the scheduler

1. **Find.** `node <this skill>/scripts/tooling.mjs detect` lists the machine's OS, time zone and which operating-system schedulers it has. Ask which other scheduler the owner uses, if any, and look at other crews' `tooling.scheduler`: one scheduler for all the owner's crews is easier to watch.
2. **Ask** (interview round 2). Propose what you found and what other crews use; never assume, even when only one was found. Offer "run by hand" too.
3. **Another scheduler**: work out with the owner, from its own help, a command that creates one job switched off (`create`) and one that lists the jobs (`list`), and how to run a job now and see past runs (`runNow`, `history`). If it has no command line, leave `create` out: the jobs are then made by hand from the printed spec.
4. **Ask how unattended runs get permissions.** Nobody answers a permission prompt in a scheduled run, so the agent needs them up front. Offer, safest first: an allow list in the agent's own settings for the root; or permission arguments in `agents.automation.args` (they fill `{args}` in the agent's `run` template). Never pick a skip-all-permissions flag yourself: name it as an option and let the owner choose it.
5. Write `tooling.scheduler` and `agents.automation` (agent, and the model and effort the owner picks, as in [interview.md](interview.md), "Picking models") into `crew.json`.

## Before

- **A scheduler that runs a command on this machine** (cron, Task Scheduler, most others): Node 18+ and the agent's command on the machine, signed in. For the issue worker, the Linear API key for the precheck, which the owner puts in `LINEAR_API_KEY` or `~/.project-crew/linear-api-key`; never in the skills repo, `crew.json` or the crontab. The machine must be on and the user logged in at the job's time: Task Scheduler jobs run only while the user is logged on.
- **A scheduler that starts an agent itself** (a cloud scheduler): every repo the job needs must be reachable there (on GitHub), and so must Linear and any data source the role reads. The prompt names the skills by their local path. Point it at where the scheduler checks out the skills repo, and tell the owner which roles lose what (a cloud job can't read a local database).

## Create

```
node <this skill>/scripts/automations.mjs <skills repo>/crew.json            # shows the plan
node <this skill>/scripts/automations.mjs <skills repo>/crew.json --apply    # creates them, switched off
node <this skill>/scripts/automations.mjs <skills repo>/crew.json --json     # every job's name, schedule, prompt and command
```

`--scheduler <cron|windows-task|agreed|by hand>` previews another way without changing `crew.json`. The script skips names that already exist. It never edits or removes a job. Without `--apply` it changes nothing and lists the jobs that already exist, which is what an audit needs. When the scheduler can't be reached, it still plans.

Every prompt first runs `node "<skills>/automations/sync-skills.mjs"`, and the parent skill's "Scheduled runs" says so too, for jobs made before the prompt had that line. It fast-forwards the skills checkout and each repo in `crew.json` (`repos`, under `project.root`) to `origin/main`, so merged skill PRs reach each job even without the issue worker, and sessions read current code. It leaves a checkout alone, and says why, when it is not on a clean `main` or has no remote.

What each job is:

- **cron**: a `# project-crew: <name>` line, then the job line. When the job is off, the job line is commented out. The job line runs `cd <root> && PATH=<the PATH at creation> node <skills>/automations/run-job.mjs <skill> --name "<name>"` (and the job's own `--agent`, `--model`, `--effort`). RRULE schedules are converted to cron.
- **windows-task**: the task `\project-crew\<name>`. It runs `node "<skills>/automations/run-job.mjs" <skill> --name "<name>"` in the root, only while the user is logged on, and never twice at once. Evenly spaced runs (every 30 minutes, 8:00–19:30) become one trigger that repeats. Other schedules get one trigger for each time of day, 48 at most.
- **agreed**: the `create` command with the job's values filled in: `{command}` for schedulers that run a command in the root, `{prompt}` (and `{agent}`, `{model}`, `{effort}`) for those that start an agent themselves, `{cron}` or `{rrule}` for the schedule, `{precheck}` for the issue worker.
- **by hand**: create each job with the scheduler's own tool from `--json`: its `schedule` (`cron` for schedulers that want cron), `timezone`, and either the `command` or the `prompt`. Write in the reference file, section "Scheduled jobs", which scheduler holds the jobs and how to see their runs.

cron and Task Scheduler use the machine's clock, not `project.timezone`. The script warns when the two differ and does not convert the times. Either set the schedule in the machine's time, or tell the owner.

## run-job.mjs

`<skills>/automations/run-job.mjs <skill> --name "<job>" [--precheck] [--dry-run]` runs a job headless. Any scheduler that can run a command can call it, and the owner can call it to run a job now. It:

1. skips the run when the same job is still running;
2. with `--precheck`, runs `ready-check.mjs`, which also syncs the skills and project checkouts, and stops unless it exits 0. Without `--precheck`, it syncs them itself;
3. starts the agent in the root: the agent's `run` template from `tooling.agents`, filled with `agents.automation` (or the job's own agent, passed as `--agent`, `--model` and `--effort`), the prompt on stdin or in `{promptFile}`;
4. logs everything to `~/.project-crew/logs/<slug>/<skill>/<time>.log`.

Exit codes: the agent's, 0 when the run was skipped, and 2 when the precheck failed (a wrong key, a stale `crew.json`). The agent, and everything it started, is stopped after `CREW_JOB_TIMEOUT_MINUTES` (default 180); it gets that deadline as `CREW_JOB_DEADLINE`.

## Test and switch on

- **Run one now.** Each run is a full agent run, so ask before running them all. A good first test is one proposing role, and the issue worker when an issue is in Ready for agent: `scheduler.runNow` in the reference, or `node <skills>/automations/run-job.mjs <skill> --name "<job>"` (`--dry-run` shows the command and prompt without running).
- **Past runs**: `scheduler.history` in the reference: the logs above, or the scheduler's own history.
- **Switch on** only with the owner's yes.
  - cron: uncomment the job line (`crontab -e`).
  - windows-task: `schtasks /Change /TN "\project-crew\<name>" /ENABLE`.
  - any other: the scheduler's own switch, as agreed.

## Change, move or remove a job

- **A schedule that moved in `crew.json`.** Show the owner the difference. With their yes, change it in the scheduler: `crontab -e`; for Task Scheduler, delete the task and run `--apply` again; any other with its own tool.
- **A different scheduler.** Agree the new `tooling.scheduler` with the owner (mode B), then run `--apply`. Remove the old jobs only with the owner's yes, so that no job runs twice: cron, delete both lines; Task Scheduler, `schtasks /Delete /TN "\project-crew\<name>"`; any other, its own tool.
- **A job that writes into a repo each run** (a blog job that drafts a post) is better in a new worktree per run: have the role's skill make its own worktree (parent rule 3.3), or use the scheduler's own option for it. `automations.mjs` doesn't create these jobs: make them by hand for a custom role that needs one, and record it in the reference file's "Scheduled jobs" section.
- **A job made by hand** that isn't a role (a daily SEO report, a blog job) still signs its comments and issues with a Source label. List it in `linear.extraSources` (`[{ "name": "daily-seo", "what": "the job \"<name>\" (made by hand)" }]`): the label then reaches the Linear skill and `render.mjs --labels`, and the reference's "Scheduled jobs" FILL says where the job runs.
- **One job on another model** (a cheap daily check): give that role its own `agent` in `crew.json` (`"prHygiene": { "enabled": true, "agent": { "agent": "<agent>", "model": "<id>" } }`). `run-job.mjs` gets it as `--agent`, `--model` and `--effort`, an agreed `create` command as `{agent}`, `{model}` and `{effort}`, and the reference names it next to the job.

## Four-eyes workers

The issue worker's design, build and review agents run the way `tooling.workers.shape` says ([config.md](config.md), "Tooling"):

- `run`: each worker is its own run of the agent's `run` command, started by `<skills>/automations/worker-run.mjs start` and awaited with `wait`, which blocks for up to 9 minutes at a time (an agent's shell call stops at 10).
- `background`: the owner's runner starts each worker (`start`), says whether it is done (`status`) and takes a review round (`send`). `worker-run.mjs` drives those commands, so the issue skill reads the same. With `wakesParent`, the parent ends its turn while a worker runs and is woken by the runner.
- `none`: one-agent mode. The issue skill says so; the design, build and review skills aren't rendered.

`run-job.mjs` passes the job's deadline as `CREW_JOB_DEADLINE`; a worker stops 5 minutes before it, and `start` refuses when less than 15 minutes are left, so the parent parks the issue in Needs decision to continue later. `worker-launch.mjs` checks each worker's agent and model before it starts (cached for a day).

The setup plan says what workers need, because nobody answers prompts while they run:

- **Permissions** up front: the builder writes files, pushes and opens PRs; design and review post on Linear. The agent's own settings for the root (recommended), or `agents.<role>.args`.
- **Linear**: each worker's agent needs its own way to Linear (`tooling.linear`).
- **A scheduler that starts the agent itself** (a cloud task) may have no agent commands or too short a time limit for workers: recommend `none` there.
