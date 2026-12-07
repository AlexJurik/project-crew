# Automations

Scheduled roles run as Orca automations. Each runs in the workspace root, and its prompt only points at the parent, the Linear skill and the role's skill: changing a skill changes the job, with nothing to edit in Orca.

## Before

- Orca installed and running; the CLI path in `tools.orcaCli` (`ORCA_CLI_COMMAND` inside Orca sessions).
- The root registered in Orca: `orca repo list`; if missing, `orca repo add --path <root> --kind folder` (or `--kind git` when the root is a repo). Ask first: it shows in the user's Orca sidebar.
- For the issue worker: Orca connected to Linear (`orca linear team list` works), because the precheck asks Linear through Orca.

## Create

```
node <this skill>/scripts/automations.mjs <skills repo>/crew.json            # shows the plan
node <this skill>/scripts/automations.mjs <skills repo>/crew.json --apply    # creates them, switched off
```

It skips names that exist and never edits or removes one. To change one that exists (a schedule moved in `crew.json`), show the user the difference and, with their yes, `orca automations edit <id> --trigger "<schedule>"`.

What it creates per job: `--trigger` from the role's schedule, `--timezone` from `project.timezone`, `--provider` `agents.automation.agent` and, when a model was chosen, `--extra-agent-args="--model <id> --effort <level>"`, `--repo path:<root> --workspace-mode existing`, and for the issue worker `--precheck 'node "<skills>/automations/ready-check.mjs"'` (exit 0 runs the job, anything else skips it without starting an agent). Every prompt first runs `node "<skills>/automations/sync-skills.mjs"`, so merged skill PRs reach each job even without the issue worker.

Without `--apply` the script changes nothing. For a job that already exists it says whether Orca runs it on the agent and model of `agents.automation`, which is what an audit needs.

## Test and switch on

- `orca automations run <id>` runs a job now (it skips the precheck). Each run is a full agent run: ask before running them all. A good first test is one proposing role and, with an issue in Ready for agent, the issue worker.
- `orca automations runs --id <id>` shows past runs, including `skipped_precheck`.
- Switch on with the owner's yes: `orca automations edit <id>` with `--enabled` (check `orca automations edit --help` for the current flag), or in Orca's Automations screen.

## A job that writes into a repo each run

Jobs that make a commit per run (a blog job that drafts a post) are better in a new worktree per run: `--repo path:<repo> --workspace-mode new-per-run --base-branch origin/main`. `automations.mjs` doesn't create those; make them by hand for a custom role that needs it, and record it in the reference file's Orca section.

## Without Orca

The skills work in any agent session. Without Orca there is no precheck and no four-eyes workers: run the issue worker in one-agent mode, and schedule jobs with whatever the user has (a cron entry that starts `claude -p "<the prompt automations.mjs prints>"` in the root, or a cloud scheduled task when the repos are reachable there). Write what was set up in the reference file.
