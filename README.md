# project-crew

A skill that gives any software project an agent crew: its own skill set, a Linear board that coordinates the work, and scheduled jobs, run with the tools the user confirms for their machine. It names no agent, runner or scheduler beyond the operating system's own: those are agreed per crew and written to its `crew.json` (`tooling`). It generalizes the Pulz8 setup (parent skill with routing and rules, a Linear skill, an issue worker that works alone or with four eyes, roles that only propose, automations).

Start with [SKILL.md](SKILL.md).

```
SKILL.md                 the skill: modes A set up, B change roles, C upgrade, D audit
references/              roles, interview, crew.json fields, Linear setup, install, automations
templates/
  crew.example.json      a filled crew.json for a made-up project
  skills/<role>/SKILL.md the project skills, with {{tags}} and FILL markers
  repo/                  README, .gitattributes, automations/ (run-job.mjs, command-template.mjs, sync-skills.mjs,
                         ready-check.mjs, worker-launch.mjs, worker-run.mjs)
  workspace/             AGENTS.md for the project root (other instruction files come from tooling)
scripts/
  render.mjs             crew.json -> a new skill set (never overwrites); --labels prints the Linear labels
  update.mjs             three-way merge of template or crew.json changes into an existing set
  check.mjs              lists FILL markers and tags still left
  automations.mjs        crew.json -> scheduled jobs in cron, Task Scheduler or through the agreed commands (dry
                         run compares with what exists; --apply creates them switched off), a spec for any other
  harnesses.mjs          one adapter per way of creating jobs
  schedule.mjs           cron and RRULE schedules, converted for each scheduler
  tooling.mjs            detect (OS, shell, time zone, OS schedulers), which <name>, check <crew.json>
  models.mjs             checks a crew.json's agent and model picks; --list runs an agent's agreed models command
  neutral.mjs            fails on any agent, runner or model name in the repo (names stored as hashes)
  lock.mjs, crew.mjs     crew.lock.json, and crew.json plus what the templates derive from it
  selftest.mjs           end-to-end check of the templates and scripts
```

## Changing the templates

1. Change a template or script.
2. `node scripts/selftest.mjs` must print "All good." It includes `neutral.mjs`: name no agent, runner or model anywhere here. `node scripts/neutral.mjs --try <word>` says whether a word is caught; `--hash <word>` adds one.
3. Commit. Projects pick the change up with mode C (`update.mjs`), which merges it into their files and keeps what they wrote by hand.

## Install

Link this folder as a skill into each skill folder your agents read, for example on Windows:

```powershell
foreach ($root in "<skill folder>", "<another skill folder>") {
  New-Item -ItemType Junction -Path "$root\project-crew" -Target "C:\Projects\project-crew"
}
```
