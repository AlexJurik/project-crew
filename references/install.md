# Install

Agents find skills in their skill folders. Link each of the project's skill folders there, so the live skills checkout is what every agent reads.

## Links

Windows (PowerShell), for each skill folder in the skills repo (every folder holding a `SKILL.md`):

```powershell
$skills = "<skills repo>"
foreach ($root in "$env:USERPROFILE\.claude\skills", "$env:USERPROFILE\.agents\skills") {
  New-Item -ItemType Directory -Force $root | Out-Null
  Get-ChildItem $skills -Directory | Where-Object { Test-Path "$($_.FullName)\SKILL.md" } | ForEach-Object {
    $link = Join-Path $root $_.Name
    if (-not (Test-Path $link)) { New-Item -ItemType Junction -Path $link -Target $_.FullName | Out-Null }
  }
}
```

macOS and Linux: `ln -s <skills repo>/<skill> ~/.claude/skills/<skill>` and the same for `~/.agents/skills`.

A name that already exists there belongs to something else: stop and tell the user. Never replace it.

`.claude/skills` is for Claude Code, `.agents/skills` for Codex and other agents that read it. Add others the user names.

## Removing a role's links

Delete the link only (`cmd /c rmdir <link>` on Windows for a junction; `rm <link>` elsewhere), never recursively: a recursive delete through a junction empties the skill folder itself.

## Workspace instructions

`render.mjs` writes `<root>/AGENTS.md` (the never-rules, and "load `<slug>` first") and `<root>/CLAUDE.md` (`@AGENTS.md`). When the root already has them, it skips them: merge the rendered text in by hand (render with `--out <temp>` to get it), keeping what was there.

Codex reads `AGENTS.md` from the folder it starts in and above it, so sessions started in a repo below the root see it. If the user also keeps a global `~/.codex/AGENTS.md`, offer one line there: "In <root>, load the `<slug>` skill first."

## Check

Start a new session in the root (or ask the user to) and ask "which skill do you load first here?". It should name `<slug>` and find it listed. Then ask it to read `<slug>-linear` and list the board's states.
