# Console & inventory

`inventory.mjs` reads every crew on this machine. `ui.mjs` shows the same to the owner in a browser. Both only read.

## How a crew is found
Through its links: a skill folder in a user skill directory whose real folder sits next to a `crew.json`. Name a crew that isn't linked yet with `--crew <skills folder>`.

## Inventory
```bash
node <this-skill>/scripts/inventory.mjs [--crew <skills folder> …] [--jobs] [--upgrade] [--json]
```

| Per crew | From |
|---|---|
| `checkout` | The skills folder's branch, changed files, and commits ahead of and behind `origin/main` as last fetched |
| `templates` | `crew.lock.json`: the project-crew commit and version it was rendered from, and how many template commits came after |
| `roles[]` | Every built-in and custom role: on or off, its skills, and its job (schedule, agent, last runs from the job runner's logs) |
| `skills[]` | Each skill folder, its role, its page on the git host, and its state in every `tooling.skillDirs` folder: `linked`, `copy`, `linked elsewhere` or `missing` |
| `findings[]` | What mode D would report from the above, as `warn` or `info` |
| `registered` (`--jobs`) | The agreed `tooling.scheduler.list`, started through the machine layer: its output, and whether it names each job |
| `upgrade` (`--upgrade`) | `update.mjs` without `--write`: each file's status and how many would change |

## Console
```bash
node <this-skill>/scripts/ui.mjs [--port <number>] [--crew <skills folder> …]
```

The owner starts it and opens the link it prints. The page shows one crew at a time: its project, board and scheduler, its roles and jobs, its skills, and an upgrade preview.

It answers on `127.0.0.1` only, to `GET` only, and gives crew data only to a request carrying the token from the link.
