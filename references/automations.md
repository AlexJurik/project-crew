# Automations

Scheduled roles run as jobs in the scheduler the owner picks: `scheduler.harness` in `crew.json`. Every job runs in the workspace root, and its prompt only points at the parent, the Linear skill and the role's skill: changing a skill changes the job, with nothing to edit in the scheduler.

| `scheduler.harness` | Where the jobs run | `automations.mjs --apply` | Issue-worker precheck |
|---|---|---|---|
| `orca` | Orca automations (Orca must be running) | creates them | Orca's own `--precheck`, asks Linear through Orca |
| `cron` | the user's crontab (macOS, Linux) | creates them | `run-job.mjs --precheck`, asks Linear's API |
| `windows-task` | Windows Task Scheduler, folder `project-crew` | creates them | `run-job.mjs --precheck`, asks Linear's API |
| `other` | anything else the user names in `scheduler.label`: Claude Code cloud scheduled tasks, GitHub Actions, launchd, the Codex app, a CI runner | prints what each job needs; you set them up with that scheduler's own tools | `run-job.mjs --precheck` where the scheduler runs a command; none where it starts an agent itself |
| `none` | nowhere: the owner runs roles by hand | nothing | — |

Crews made before the field existed have no `scheduler` and count as `orca`.

## Pick the harness

1. **Detect.** `node <this skill>/scripts/automations.mjs --detect` lists the schedulers this machine has (Orca, cron, Task Scheduler), the agent CLIs (`claude`, `codex`) and the machine's time zone. Also look at other crews' `crew.json` (`scheduler.harness`): one scheduler for all the owner's crews is easier to watch.
2. **Ask** (interview round 2). Recommend, in order: what the owner's other crews use; Orca when it is installed (it shows runs, skips the agent when the precheck says so, and has the four-eyes workers); else the OS scheduler (`windows-task` on Windows, `cron` elsewhere). Offer `other` for a scheduler they name and `none`.
3. **Ask how unattended runs get permissions** when the harness is not Orca. Nobody answers a permission prompt in a scheduled run, so the agent needs them up front. Offer, safest first:
   - an allow list in the root's `.claude/settings.json` (Claude Code) or a Codex profile, with `scheduler.command` left at its default;
   - a permission flag in `scheduler.command`, which replaces the default command line, so repeat the model there: `["claude", "-p", "--model", "<id>", "--permission-mode", "acceptEdits"]` or `["codex", "exec", "-m", "<id>", "--full-auto", "-"]`. Never pick a skip-all-permissions flag yourself: name it as an option and let the owner choose it.
4. Write `scheduler` and `agents.automation` (agent, and the model and effort the owner picks, as in SKILL.md "Picking models") into `crew.json`.

## Before

- **orca**: Orca installed and running. Put the CLI's full path in `tools.orcaCli` (it is `ORCA_CLI_COMMAND` inside Orca sessions). Register the root in Orca: check `orca repo list`, and if it is missing, run `orca repo add --path <root> --kind folder` (or `--kind git` when the root is a repo). Ask first, because it shows in the user's Orca sidebar. For the issue worker, Orca must be connected to Linear (`orca linear team list` works).
- **cron, windows-task, and `other` that runs commands**: Node 18+ and the agent CLI on the machine. The agent must be signed in. For the issue worker, a Linear personal API key, for the precheck. The owner puts it in the `LINEAR_API_KEY` user environment variable or in `~/.project-crew/linear-api-key`. Never put it in the skills repo, `crew.json` or the crontab. The machine must be on and the user logged in at the job's time, because Task Scheduler jobs run only while the user is logged on.
- **`other` that starts an agent itself** (a cloud scheduler): every repo the job needs must be reachable there (on GitHub), and so must Linear (a connector) and any data source the role reads. The prompt names the skills by their local path. Point it at where the scheduler checks out the skills repo, and tell the owner which roles lose what (a cloud job can't read a local database).

## Create

```
node <this skill>/scripts/automations.mjs <skills repo>/crew.json            # shows the plan
node <this skill>/scripts/automations.mjs <skills repo>/crew.json --apply    # orca, cron, windows-task: creates them, switched off
node <this skill>/scripts/automations.mjs <skills repo>/crew.json --json     # every job's name, schedule, prompt and command
```

`--harness <id>` previews another scheduler without changing `crew.json`. The script skips names that already exist. It never edits or removes a job. Without `--apply` it changes nothing and lists the jobs that already exist; in Orca it also says whether each runs on the agent and model of `agents.automation` (or the role's own `agent`), which is what an audit needs. When the scheduler can't be reached, it still plans.

Every prompt first runs `node "<skills>/automations/sync-skills.mjs"`, and the parent skill's "Scheduled runs" says so too, for jobs made before the prompt had that line. It fast-forwards the skills checkout and each repo in `crew.json` (`repos`, under `project.root`) to `origin/main`, so merged skill PRs reach each job even without the issue worker, and sessions read current code. It leaves a checkout alone, and says why, when it is not on a clean `main` or has no remote.

What each job is:

- **orca**: `orca automations create` with `--trigger` (the role's schedule), `--timezone` (`project.timezone`), `--provider` (`agents.automation.agent`, or the role's own `agent`), and, when a model was chosen, `--extra-agent-args="--model <id> --effort <level>"`. It also passes `--repo path:<root> --workspace-mode existing` and the prompt. The issue worker also gets `--precheck 'node "<skills>/automations/ready-check.mjs"'`. When the precheck exits 0, the job runs. Any other exit skips it without starting an agent.
- **cron**: a `# project-crew: <name>` line, then the job line. When the job is off, the job line is commented out. The job line runs `cd <root> && PATH=<the PATH at creation> node <skills>/automations/run-job.mjs <skill> --name "<name>"`. RRULE schedules are converted to cron.
- **windows-task**: the task `\project-crew\<name>`. It runs `node "<skills>/automations/run-job.mjs" <skill> --name "<name>"` in the root, only while the user is logged on, and never twice at once. Evenly spaced runs (every 30 minutes, 8:00–19:30) become one trigger that repeats. Other schedules get one trigger for each time of day, 48 at most.
- **other**: create each job with the scheduler's own tool. For Claude Code cloud tasks, that is the `schedule` skill. For GitHub Actions, it is a workflow file in a repo, made through a branch and a PR. Use the job's `schedule` (`cron` in `--json` for schedulers that want cron), `timezone`, and either the `command` (schedulers that run a command in the root) or the `prompt` (schedulers that start an agent themselves). Write in the reference file, section "Scheduled jobs", which scheduler holds the jobs and how to see their runs.

cron and Task Scheduler use the machine's clock, not `project.timezone`. The script warns when the two differ and does not convert the times. Either set the schedule in the machine's time, or tell the owner.

## run-job.mjs

`<skills>/automations/run-job.mjs <skill> --name "<job>" [--precheck] [--dry-run]` is the harness-neutral way to run a job. cron and Task Scheduler call it. Any scheduler that can run a command can call it. The owner can call it to run a job now. It:

1. skips the run when the same job is still running;
2. with `--precheck`, runs `ready-check.mjs`, which also syncs the skills and project checkouts, and stops unless it exits 0. Without `--precheck`, it syncs them itself;
3. starts the agent in the root with the prompt on stdin. That is `scheduler.command` when set; otherwise it is built from `agents.automation`, or from the job's own `agent` passed as `--agent`, `--model` and `--effort`: `claude -p --model <id> --effort <level>` or `codex exec -m <id> -c model_reasoning_effort=<level> -`, without the model flags when no model was chosen. `{prompt}` in `scheduler.command` puts the prompt in an argument instead;
4. logs everything to `~/.project-crew/logs/<slug>/<skill>/<time>.log`.

Exit codes: the agent's, 0 when the run was skipped, and 2 when the precheck failed (a wrong key, a stale `crew.json`).

## Test and switch on

- **Run one now.** Each run is a full agent run, so ask before running them all. A good first test is one proposing role, and the issue worker when an issue is in Ready for agent.
  - orca: `orca automations run <id>` (it skips the precheck).
  - Everything else: `node <skills>/automations/run-job.mjs <skill> --name "<job>"`, or `--dry-run` to see the command and prompt without running.
- **Past runs.**
  - orca: `orca automations runs --id <id>`, which includes `skipped_precheck`.
  - cron and windows-task: the logs above.
  - other: the scheduler's own history.
- **Switch on** only with the owner's yes.
  - orca: `orca automations edit <id>` with `--enabled` (check `orca automations edit --help`), or Orca's Automations screen.
  - cron: uncomment the job line (`crontab -e`).
  - windows-task: `schtasks /Change /TN "\project-crew\<name>" /ENABLE`.
  - other: the scheduler's own switch.

## Change, move or remove a job

- **A schedule that moved in `crew.json`.** Show the owner the difference. With their yes, change it in the scheduler:
  - orca: `orca automations edit <id> --trigger "<schedule>"`;
  - cron: `crontab -e`;
  - windows-task: delete the task and run `--apply` again;
  - other: the scheduler's own tool.
- **A different harness.** Set `scheduler` in `crew.json` (mode B), then run `--apply` for the new harness. Remove the old jobs only with the owner's yes, so that no job runs twice:
  - orca: `orca automations remove <id>`;
  - cron: delete both lines;
  - windows-task: `schtasks /Delete /TN "\project-crew\<name>"`.
- **A job that writes into a repo each run** (a blog job that drafts a post) is better in a new worktree per run. In Orca, that is `--repo path:<repo> --workspace-mode new-per-run --base-branch origin/main`. Elsewhere, have the role's skill make its own worktree (parent rule 3.3). `automations.mjs` doesn't create these jobs: make them by hand for a custom role that needs one, and record it in the reference file's "Scheduled jobs" section.
- **A job made by hand** that isn't a role (a daily SEO report, a blog job) still signs its comments and issues with a Source label. List it in `linear.extraSources` (`[{ "name": "daily-seo", "what": "the job \"<name>\" (made by hand)" }]`): the label then reaches the Linear skill and `render.mjs --labels`, and the reference's "Scheduled jobs" FILL says where the job runs.
- **One job on another model** (a cheap daily check): give that role its own `agent` in `crew.json` (`"prHygiene": { "enabled": true, "agent": { "agent": "claude", "model": "<id>" } }`). Orca gets it as that job's `--provider` and `--extra-agent-args`, `run-job.mjs` as `--agent`, `--model` and `--effort`, and the reference names it next to the job.

## Without Orca

The scheduled jobs don't need Orca. The four-eyes issue worker's design, build and review agents run where `roles.implementation.workers` says ([config.md](config.md)):

- `orca`: Orca workers, which wake the parent when they finish. Only with the `orca` harness (or `none`, run by hand in Orca).
- `cli` (the default outside Orca): each worker is its own headless run of the agent and model in `agents.<role>`, started by `<skills>/automations/worker-run.mjs start` and awaited with `wait`, which blocks for up to 9 minutes at a time (an agent's shell call stops at 10). `run-job.mjs` passes the job's deadline as `CREW_JOB_DEADLINE`; a worker stops 5 minutes before it, and `start` refuses when less than 15 minutes are left, so the parent parks the issue in Needs decision to continue later. `worker-launch.mjs` checks each agent with `--version` and one short run on the chosen model (cached for a day).
- `none`: one-agent mode. The issue skill says so; the design, build and review skills aren't rendered.

For `cli`, the setup plan says what the workers need, because nobody answers prompts in a headless run:

- **Permissions** up front: the builder writes files, pushes and opens PRs; design and review post on Linear. An allow list in the root's agent settings (recommended), or `agents.<role>.args`. Codex's default sandbox blocks pushes.
- **Linear**: a headless `claude -p` worker needs the Linear MCP in the user's or the project's config; a `codex exec` worker needs its own Linear access.
- **A scheduler that starts the agent itself** (`other`, a cloud task) may have no agent CLIs or too short a time limit for workers: recommend `none` there.
