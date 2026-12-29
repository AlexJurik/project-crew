const token = location.hash.slice(1);
const main = document.getElementById("main");
const SHORT_COMMIT = 7;
const LINKED = "linked";

function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (name === "class") node.className = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child !== undefined && child !== null && child !== ""));
  return node;
}

function link(url, text) {
  return el("a", { href: url, target: "_blank", rel: "noreferrer" }, text);
}

function capitalized(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : "";
}

function withoutScheme(url) {
  return url.replace(/^https?:\/\//, "");
}

async function ask(path) {
  const response = await fetch(path, { headers: { "x-crew-token": token } });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? `The console answered ${response.status}.`);
  return value;
}

function crewQuery(crew) {
  return `crew=${encodeURIComponent(crew.skillsDir)}`;
}

function chosenCrew(crews) {
  const asked = new URLSearchParams(location.search).get("crew");
  return crews.find((crew) => crew.slug === asked || crew.skillsDir === asked) ?? crews[0];
}

function crewAddress(crew) {
  return `?crew=${encodeURIComponent(crew.slug || crew.skillsDir)}#${token}`;
}

function showCrewLinks(crews, chosen) {
  const links = crews.map((crew) => el("a", { href: crewAddress(crew), "aria-current": crew === chosen ? "page" : undefined }, crew.name));
  document.getElementById("crews").replaceChildren(...links);
}

function date(text) {
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? "" : parsed.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function dateAndTime(text) {
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function checkoutWords(checkout) {
  if (!checkout.isRepo) return "Not a git checkout";
  const changes = checkout.changedFiles ? `${checkout.changedFiles} changed files` : "no local changes";
  return `On ${checkout.branch}, ${changes}`;
}

function templateWords(templates) {
  const from = templates.renderedFrom === "unknown" ? "" : ` from ${templates.renderedFrom.slice(0, SHORT_COMMIT)}`;
  const version = templates.renderedVersion ? ` with project-crew ${templates.renderedVersion}` : "";
  const when = date(templates.renderedAt) ? ` on ${date(templates.renderedAt)}` : "";
  return `Rendered${from}${version}${when}`;
}

function fact(name, ...value) {
  return [el("dt", {}, name), el("dd", {}, ...value)];
}

function facts(crew) {
  const board = [crew.board.tool, crew.board.team, crew.board.project].filter(Boolean).join(", ");
  return el("dl", { class: "facts" },
    fact("Project", el("code", {}, crew.root)),
    fact("Skills", crew.checkout.url ? link(crew.checkout.url, withoutScheme(crew.checkout.url)) : el("code", {}, crew.skillsDir), el("div", { class: "quiet" }, checkoutWords(crew.checkout))),
    fact("Board", crew.board.url ? link(crew.board.url, board) : board),
    fact("Scheduler", crew.scheduler.label, el("div", { class: "quiet" }, `Times are in ${crew.timezone}`)),
    fact("Templates", templateWords(crew.templates)),
  );
}

function findingList(title, findings, className) {
  if (!findings.length) return [];
  return [el("h2", { class: className }, title), el("ul", {}, findings.map((finding) => el("li", {}, finding.text)))];
}

function scheduleCell(role) {
  if (!role.enabled) return el("td", { class: "quiet" }, "Off");
  if (!role.job) return el("td", {}, "On demand");
  return el("td", { title: role.job.schedule }, role.job.scheduleInWords || el("code", {}, role.job.schedule), role.job.runsIn ? el("div", { class: "quiet" }, `In ${role.job.runsIn}`) : "");
}

function lastRunWords(run) {
  if (!run) return "";
  const outcome = run.finished ? (run.exitCode === 0 ? "done" : `exit code ${run.exitCode}`) : run.lastLine;
  return `${dateAndTime(run.startedAt)}, ${outcome}`;
}

function lastRunCell(role) {
  const run = role.job?.runs[0];
  const failed = run?.finished && run.exitCode !== 0;
  return el("td", { class: failed ? "attention" : undefined }, lastRunWords(run));
}

function rolesTable(crew) {
  const someJobHasRuns = crew.roles.some((role) => role.job?.runs.length);
  const someJobIsScheduled = crew.roles.some((role) => role.job);
  const showsScheduler = someJobIsScheduled && crew.scheduler.canList;
  const head = ["Role", "Schedule", "Agent", ...(showsScheduler ? [crew.scheduler.label] : []), ...(someJobHasRuns ? ["Last run"] : [])];
  const rows = crew.roles.map((role) => el("tr", {},
    el("td", { class: role.enabled ? "name" : "name quiet" }, role.title),
    scheduleCell(role),
    el("td", {}, role.job?.agent ?? ""),
    showsScheduler ? el("td", { class: "state quiet", "data-job": role.job?.name }, role.job ? "Checking" : "") : "",
    someJobHasRuns ? lastRunCell(role) : "",
  ));
  const table = el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, head.map((name) => el("th", { scope: "col" }, name)))), el("tbody", {}, rows)));
  return [table, showsScheduler ? el("div", { class: "after-table" }) : ""];
}

function showRegisteredJobs(section, registered) {
  for (const cell of section.querySelectorAll("td[data-job]")) {
    const job = registered.jobs.find((entry) => entry.name === cell.dataset.job);
    cell.textContent = registered.ok ? (job?.listed ? "Listed" : "Not listed") : "";
    cell.className = registered.ok && job && !job.listed ? "state attention" : "state";
  }
  const note = registered.ok
    ? el("details", {}, el("summary", {}, "Everything the scheduler lists"), el("pre", {}, registered.output || "Nothing."))
    : el("p", { class: "attention" }, `The scheduler's list can't be read: ${registered.error}`);
  section.querySelector(".after-table").replaceChildren(note);
}

async function loadRegisteredJobs(crew, section) {
  if (!section.querySelector("td[data-job]")) return;
  try {
    showRegisteredJobs(section, await ask(`/api/jobs?${crewQuery(crew)}`));
  } catch (error) {
    showRegisteredJobs(section, { ok: false, error: error.message, jobs: [] });
  }
}

function folderName(dir) {
  return dir.replace(/^.*\/(\.?[^/]+\/[^/]+)$/, "$1");
}

function linkSentence(crew, skills) {
  if (!crew.skillDirs.length) return "No skill folder is agreed in crew.json, so no skill is linked.";
  const everySkillLinked = skills.every((skill) => skill.links.every((entry) => entry.state === LINKED));
  return everySkillLinked ? `All ${skills.length} skills are linked in ${crew.skillDirs.join(" and ")}.` : "";
}

function skillsSection(crew) {
  const skills = crew.skills.filter((skill) => skill.exists);
  const sentence = linkSentence(crew, skills);
  const dirs = sentence ? [] : crew.skillDirs;
  const head = ["Skill", "Role", "What it does", ...dirs.map(folderName)];
  const rows = skills.map((skill) => el("tr", {},
    el("td", { class: "name" }, skill.url ? link(skill.url, skill.name) : skill.name),
    el("td", { class: "name" }, skill.usedBy),
    el("td", {}, skill.description),
    dirs.map((dir) => {
      const state = skill.links.find((entry) => entry.dir === dir)?.state ?? "";
      return el("td", { class: state === LINKED ? "state" : "state attention" }, capitalized(state));
    }),
  ));
  return [
    el("h2", {}, "Skills"),
    sentence ? el("p", { class: "quiet" }, sentence) : "",
    el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, head.map((name) => el("th", { scope: "col" }, name)))), el("tbody", {}, rows))),
  ];
}

function upgradeResult(preview) {
  if (!preview.ok) return el("p", { class: "attention" }, `The upgrade can't be previewed: ${preview.error}`);
  const changing = preview.files.filter((file) => !["unchanged", "yours"].includes(file.status));
  const warnings = preview.warnings.map((warning) => el("p", { class: "attention" }, warning));
  if (!changing.length) return el("div", {}, warnings, el("p", {}, `The crew matches the installed templates. ${preview.files.length} files checked.`));
  const rows = changing.map((file) => el("tr", {}, el("td", { class: "name" }, file.status), el("td", {}, el("code", {}, file.file), file.note ? ` ${file.note}` : "")));
  return el("div", {}, warnings,
    el("p", {}, `${changing.length} files would change. Ask an agent to upgrade this project's crew with project-crew.`),
    el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Change"), el("th", { scope: "col" }, "File"))), el("tbody", {}, rows))),
  );
}

function upgradeSection(crew) {
  const result = el("div", { class: "result", "aria-live": "polite" });
  const button = el("button", { type: "button" }, "Preview upgrade");
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Previewing";
    try {
      result.replaceChildren(upgradeResult(await ask(`/api/upgrade?${crewQuery(crew)}`)));
    } catch (error) {
      result.replaceChildren(upgradeResult({ ok: false, error: error.message }));
    }
    button.disabled = false;
    button.textContent = "Preview upgrade";
  });
  const newer = crew.templates.newerTemplateCommits;
  const state = newer ? `project-crew's templates have ${newer} newer commits than this crew was rendered from.` : "";
  return [el("h2", {}, "Upgrade"), state ? el("p", {}, state) : "", button, result];
}

function showCrew(crew) {
  if (crew.error) {
    return main.replaceChildren(el("h1", {}, crew.name), el("p", { class: "attention" }, crew.findings[0].text), el("p", {}, el("code", {}, crew.skillsDir)));
  }
  const warnings = crew.findings.filter((finding) => finding.level === "warn");
  const notes = crew.findings.filter((finding) => finding.level !== "warn");
  const roles = el("section", {}, el("h2", {}, "Roles"), rolesTable(crew));
  main.replaceChildren(
    el("h1", {}, crew.name),
    crew.summary ? el("p", { class: "quiet" }, crew.summary) : "",
    ...findingList("Needs attention", warnings, "attention"),
    facts(crew),
    roles,
    ...skillsSection(crew),
    ...upgradeSection(crew),
    ...findingList("Notes", notes),
  );
  loadRegisteredJobs(crew, roles);
}

function showNoCrew() {
  main.replaceChildren(
    el("h1", {}, "No crew on this machine yet"),
    el("p", {}, "Open a coding agent in a project folder and ask it to set up a software factory with project-crew. Once the crew's skills are linked, it shows up here."),
  );
}

function showProblem(error) {
  main.replaceChildren(el("h1", {}, "The console can't load"), el("p", { class: "attention" }, error.message));
}

async function start() {
  try {
    const found = await ask("/api/inventory");
    document.getElementById("version").textContent = found.projectCrew.version;
    if (!found.crews.length) return showNoCrew();
    const chosen = chosenCrew(found.crews);
    showCrewLinks(found.crews, chosen);
    document.title = `${chosen.name} - project-crew console`;
    showCrew(chosen);
  } catch (error) {
    showProblem(error);
  }
}

start();
