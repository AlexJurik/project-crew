# project-crew

A skill that gives any software project an agent crew: its own skill set, a Linear board that coordinates the work, and scheduled jobs in the scheduler the user picks (Orca, cron, Windows Task Scheduler, or another). It generalizes the Pulz8 setup (parent skill with routing and rules, a Linear skill, an issue worker that works alone or with four eyes, roles that only propose, automations).

Start with [SKILL.md](SKILL.md).

```
SKILL.md                 the skill: modes A set up, B change roles, C upgrade, D audit
references/              roles, interview, crew.json fields, Linear setup, install, automations
templates/
  crew.example.json      a filled crew.json for a made-up project
  skills/<role>/SKILL.md the project skills, with {{tags}} and FILL markers
  repo/                  README, .gitattributes, automations/ (run-job.mjs, agent-command.mjs, sync-skills.mjs,
                         ready-check.mjs, worker-launch.mjs, worker-run.mjs)
  workspace/             AGENTS.md and CLAUDE.md for the project root
scripts/
  render.mjs             crew.json -> a new skill set (never overwrites); --labels prints the Linear labels
  update.mjs             three-way merge of template or crew.json changes into an existing set
  check.mjs              lists FILL markers and tags still left
  automations.mjs        crew.json -> scheduled jobs in Orca, cron or Task Scheduler (dry run compares with
                         what exists; --apply creates them switched off), a spec for any other scheduler, --detect
  harnesses.mjs          one adapter per scheduler, and detection
  schedule.mjs           cron and RRULE schedules, converted for each scheduler
  models.mjs             the agents and models Orca can run; checks a crew.json's picks (without Orca, with
                         one short run of each agent's CLI)
  lock.mjs, crew.mjs     crew.lock.json, and crew.json plus what the templates derive from it
  selftest.mjs           end-to-end check of the templates and scripts
```

## Changing the templates

1. Change a template or script.
2. `node scripts/selftest.mjs` must print "All good."
3. Commit. Projects pick the change up with mode C (`update.mjs`), which merges it into their files and keeps what they wrote by hand.

## Install

Link this folder as a skill (Windows):

```powershell
foreach ($root in "$env:USERPROFILE\.claude\skills", "$env:USERPROFILE\.agents\skills") {
  New-Item -ItemType Junction -Path "$root\project-crew" -Target "C:\Projects\project-crew"
}
```
