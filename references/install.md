# Install & verify

Skill links live strictly inside **user-scoped** skill directories under `$HOME` (`tooling.skillDirs`)—never system-wide paths. Preview first and create links only after the owner confirms. Stop and ask if a conflicting name already exists.

Give the owner a list of source folders containing `SKILL.md` and proposed destinations. The owner manages links through their agent's installation tools. Verify the resulting paths read-only. Report conflicts without replacing or removing anything.

**Workspace files:** `render.mjs` writes `<root>/AGENTS.md` and `tooling.instructionFiles` (skips existing files—merge manually using `--out <temp>`). Verify in a fresh session in `<root>` that the agent loads `<slug>` and reads the board skill (`<slug>-board`).
