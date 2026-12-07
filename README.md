# project-crew

A skill that gives any software project an agent crew: its own skill set, a Linear board that coordinates the work, and scheduled Orca jobs. It generalizes the Pulz8 setup (parent skill with routing and rules, a Linear skill, an issue worker that works alone or with four eyes, roles that only propose, automations).

Start with [SKILL.md](SKILL.md).

```
SKILL.md                 the skill: modes A set up, B change roles, C upgrade, D audit
references/              roles, interview, crew.json fields, Linear setup, install, automations
templates/
  crew.example.json      a filled crew.json for a made-up project
  skills/<role>/SKILL.md the project skills, with {{tags}} and FILL markers
  repo/                  README, .gitattributes, automations/ (ready-check.mjs, sync-skills.mjs)
  workspace/             AGENTS.md and CLAUDE.md for the project root
scripts/
  render.mjs             crew.json -> a new skill set (never overwrites)
  update.mjs             three-way merge of template or crew.json changes into an existing set
  check.mjs              lists FILL markers and tags still left
  automations.mjs        crew.json -> Orca automations (dry run; --apply creates them switched off)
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
