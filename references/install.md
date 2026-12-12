# Install

Agents find skills in their skill folders. Link each of the project's skill folders into every folder in `tooling.skillDirs` (agreed with the owner), so the live skills checkout is what every agent reads.

## Links

Windows (PowerShell), for each skill folder in the skills repo (every folder holding a `SKILL.md`):

```powershell
$skills = "<skills repo>"
foreach ($root in "<each folder in tooling.skillDirs>") {
  New-Item -ItemType Directory -Force $root | Out-Null
  Get-ChildItem $skills -Directory | Where-Object { Test-Path "$($_.FullName)\SKILL.md" } | ForEach-Object {
    $link = Join-Path $root $_.Name
    if (-not (Test-Path $link)) { New-Item -ItemType Junction -Path $link -Target $_.FullName | Out-Null }
  }
}
```

macOS and Linux: `ln -s <skills repo>/<skill> <skill folder>/<skill>` for each folder in `tooling.skillDirs`.

A name that already exists there belongs to something else: stop and tell the user. Never replace it.

## Removing a role's links

Delete the link only (`cmd /c rmdir <link>` on Windows for a junction; `rm <link>` elsewhere), never recursively: a recursive delete through a junction empties the skill folder itself.

## Workspace instructions

`render.mjs` writes `<root>/AGENTS.md` (the never-rules, and "load `<slug>` first") and each file in `tooling.instructionFiles` (for agents that read another file name; its text was agreed with the owner, often a single line that imports `AGENTS.md`). When the root already has them, it skips them: merge the rendered text in by hand (render with `--out <temp>` to get it), keeping what was there.

If an agent the owner uses also reads a global instruction file of its own, offer one line there: "In <root>, load the `<slug>` skill first."

## Check

Start a new session in the root (or ask the user to) and ask "which skill do you load first here?". It should name `<slug>` and find it listed. Then ask it to read `<slug>-linear` and list the board's states.
