# Install & verify

Skill links live strictly inside **user-scoped** skill directories under `$HOME` (`tooling.skillDirs`)—never system-wide paths. Preview first and create links only after the owner confirms. Stop and ask if a conflicting name already exists.

**Windows (PowerShell, run by owner or after confirmation):**
```powershell
$skills = "<skills repo>"
foreach ($root in "<each user dir in tooling.skillDirs>") {
  New-Item -ItemType Directory -Force $root | Out-Null
  Get-ChildItem $skills -Directory | Where-Object { Test-Path "$($_.FullName)\SKILL.md" } | ForEach-Object {
    $link = Join-Path $root $_.Name
    if (-not (Test-Path $link)) { New-Item -ItemType Junction -Path $link -Target $_.FullName | Out-Null }
  }
}
```

**macOS / Linux:** `ln -s <skills repo>/<skill> <user skill dir>/<skill>` for each dir in `tooling.skillDirs`.

**Removing a link:** delete only the link (`cmd /c rmdir <link>` on Windows; `rm <link>` on POSIX)—never recursively, or you wipe the target folder.

**Workspace files:** `render.mjs` writes `<root>/AGENTS.md` and `tooling.instructionFiles` (skips existing files—merge manually using `--out <temp>`). Verify in a fresh session in `<root>` that the agent loads `<slug>` and reads `<slug>-linear`.
