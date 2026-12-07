# {{project.name}} workspace

Everything below {{paths.root}} is {{project.name}}.

## Always, in every session here

1. Load the skill `{{project.slug}}` ({{paths.skills}}/{{project.slug}}/SKILL.md) before any work. It routes your prompt to the right child skill and holds the full rules.
2. Log your work on the {{project.name}} Linear board (project {{linear.project}} in team {{linear.team}}, which other products share): an issue for real work you start, PR links and status as you go, Triage issues for actionable things you won't do now, Needs decision for anything {{owner.name}} must decide.
3. Never merge PRs, push to main or deploy unless {{owner.name}} says merge, ship or deploy in this session. "Push" means push the branch.
4. Never switch branches in a main checkout; other sessions use them. Work in your own worktree under {{paths.worktrees}}.
5. Only {{owner.name}} moves Linear issues to Ready for agent.
6. Never edit {{paths.skills}} directly: it is a git repo on main that every agent reads. Change skills through a branch and a draft PR.
