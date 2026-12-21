# The machine layer: `automations/platform.mjs`

project-crew ships no code for a particular operating system. The few things that depend on the machine (finding a program, starting it with its arguments intact, stopping it with everything it started, and writing a launcher like the ones the agent CLIs use) live in one module per crew: `<skills>/automations/platform.mjs`. **You write it**, for the machine the crew runs on, when you set the crew up (mode A), and again in modes B and C when it is missing or the machine changed. Everything else in the crew stays the same on every machine.

## When to write it
- **Mode A**, after the interview: write it, check it, record it (below), then run `tooling.mjs check`.
- **Modes B and C**, in the skills worktree: when `automations/platform.mjs` is missing, or `tooling.platform.osType` in `crew.json` isn't this machine's `os.type()`. `update.mjs --write` refuses without it, `check.mjs` flags it, and every job refuses to start when the `osType` doesn't match.
- **Mode D**: run `node <this-skill>/scripts/platform-check.mjs <skills>/automations/platform.mjs` and report its result.

## How
1. Find out how this machine starts programs: run `node <this-skill>/scripts/tooling.mjs detect` and look, with your own shell, at how the agent CLIs the owner uses are installed (a native binary, a script with an interpreter line, a shim a package manager wrote, …) and which shell, if any, such a launcher needs.
2. Write `<skills>/automations/platform.mjs` to the contract below. Use Node built-ins only (`node:child_process`, `node:fs`, `node:path`, `node:os`); import nothing else, and do nothing at module top level but declare. Write no comments in it: name its functions and constants so they say what they do and why, and record the machine it was written for and how it works in `tooling.platform` (step 4).
3. Run `node <this-skill>/scripts/platform-check.mjs <skills>/automations/platform.mjs` and fix the module until every line is `ok`. Never change the check to pass it.
4. Record it in `crew.json` → `tooling.platform`: `{ "osType": "<os.type() on this machine>", "about": "<one line: how it finds, starts and stops programs here>" }`. `about` is printed in `ops.md` under the machine.
5. Commit it to the skills repo with the rest, through a branch and a draft PR, so a human reviews it.

## The contract
Exactly these four named exports. Nothing else is exported or needed.

| Export | Does |
|---|---|
| `findProgram(name) -> string \| undefined` | The full path of the program a crew's command names, found the way `start` would find it. `name` is a bare program name (looked up on `PATH` from `process.env`, with whatever the machine adds to a bare name to make it runnable) or a path (returned when that program exists). `undefined` when there is none. |
| `start(argv, options) -> ChildProcess` | Starts `argv[0]` (a bare name or a path) with the arguments `argv.slice(1)`, like `child_process.spawn(program, args, options)`: `options` holds `cwd`, `env` and `stdio`, and the result is the `ChildProcess`, whose `close` event gives the exit code and whose `stdin`/`stdout`/`stderr` are the program's when piped. **Every argument reaches the program byte for byte**, whatever shell a launcher runs under. It opens no window. The program must be stoppable with `stop`, together with every process it starts. |
| `stop(child)` | Stops a `ChildProcess` from `start` and its whole tree at once (a timed-out agent leaves nothing running). It never throws, also when the process already ended. After it, the child's `close` event fires. |
| `writeLauncher(dir, name, script) -> string` | Writes a program called `name` in the folder `dir` that runs `node <script>` (use `process.execPath`) with the arguments it gets, passes its stdin through and exits with the script's exit code. It is installed the way this machine's agent CLIs are: on a machine where they are shims a shell runs, write such a shim. Returns the launcher's full path; `findProgram(name)` finds it once `dir` is on `PATH`. The check and the selftest start every program through one. |

## What the check runs
`platform-check.mjs` writes its launchers with `writeLauncher` in a folder whose path has a space, puts that folder first on `PATH`, and checks:
- the four exports;
- `findProgram` finds a launcher by bare name and by path, and gives `undefined` for a program that isn't there;
- these arguments arrive unchanged, through a launcher started by bare name and by full path: `a b`, the empty string, `%PATH%`, `JA-1 %PATH% build`, `50%`, `$HOME`, `a&b`, `x|y`, `<`, `>`, `^`;
- stdin reaches the program and its exit code comes back;
- a program that isn't there fails (an `error` event or a non-zero exit), instead of hanging;
- `stop` ends the program and a process it started within 5 s, and the child reports its end;
- `stop` doesn't throw on a program that already ended.

An argument holding a double quote isn't required: through some launcher shells there is no reliable way to pass one, and the crew's commands don't use one.

## Who loads it
Only entry points, inside their `main()` (`run-job.mjs` after it syncs the checkouts, so a fixed module merged to the skills repo arrives first, and with the reason in the job's log when it can't be used): `run-job.mjs`, `worker.mjs`, `worker-launch.mjs`, `worker-run.mjs`, and `ready-check.mjs` when `tooling.precheck` is commands (the built-in precheck starts no program and doesn't load it), call `loadPlatform(<skills>)` from `command-template.mjs`, which reads `<skills>/crew.json`, refuses a module written for another `osType`, and imports the module. `ready-check.mjs` runs before any sync; when it can't use the layer it syncs the skills checkout, so a fixed layer merged to the skills repo is there for the next run, and exits 2. project-crew's `tooling.mjs check`, `models.mjs` and `selftest.mjs --platform <file>` load the one next to the `crew.json` they are given. No template imports `./platform.mjs` at its top: project-crew's own scripts import the templates, and must work before a crew has a machine layer.
