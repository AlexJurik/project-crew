// Reads a job's schedule (a 5-field cron or a simple RRULE) and converts it to cron,
// the neutral form the job specs carry next to the schedule as written.
//
// Supported: cron with `*`, `*/n`, `a`, `a-b`, `a-b/n` and lists in the minute, hour
// and weekday fields (day of month and month are kept as written); RRULE with FREQ=DAILY or WEEKLY, BYDAY (plain day codes), BYHOUR and
// BYMINUTE. Anything else is refused with a message, so the job is made by hand.

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const DAY_NAMES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

// -> { cron, minutes, hours, weekdays } with weekdays 0 (Sunday) to 6.
export function parseSchedule(text) {
  const schedule = String(text).trim();
  return /^FREQ=/i.test(schedule) ? parseRrule(schedule) : parseCron(schedule);
}

function parseCron(schedule) {
  const fields = schedule.split(/\s+/);
  if (fields.length !== 5) throw new Error(`"${schedule}" is neither a 5-field cron nor an RRULE`);
  const [minute, hour, , , weekday] = fields;
  return {
    cron: schedule,
    minutes: expand(minute, 0, 59),
    hours: expand(hour, 0, 23),
    weekdays: [...new Set(expand(weekday.toUpperCase(), 0, 7, DAY_NAMES).map((day) => day % 7))].sort((a, b) => a - b),
  };
}

function expand(field, min, max, names = []) {
  const values = new Set();
  for (const part of field.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    const [from, to] = range === "*" ? [min, max] : range.split("-").map((value) => toNumber(value, names));
    const last = to ?? (stepText === undefined ? from : max);
    if (![from, last, step].every(Number.isInteger) || from < min || last > max || from > last || step < 1) {
      throw new Error(`Can't read the cron field "${field}"`);
    }
    for (let value = from; value <= last; value += step) values.add(value);
  }
  return [...values].sort((a, b) => a - b);
}

function toNumber(value, names) {
  const index = names.indexOf(value);
  return index >= 0 ? index : Number(value);
}

function parseRrule(schedule) {
  const parts = Object.fromEntries(schedule.toUpperCase().split(";").map((part) => part.split("=")));
  const unsupported = Object.keys(parts).filter((key) => !["FREQ", "BYDAY", "BYHOUR", "BYMINUTE", "INTERVAL"].includes(key));
  if (unsupported.length || (parts.INTERVAL && parts.INTERVAL !== "1")) throw new Error(`"${schedule}": only FREQ, BYDAY, BYHOUR and BYMINUTE are supported`);
  if (!["DAILY", "WEEKLY"].includes(parts.FREQ)) throw new Error(`"${schedule}": only FREQ=DAILY or WEEKLY is supported`);
  if (parts.FREQ === "WEEKLY" && !parts.BYDAY) throw new Error(`"${schedule}": a weekly rule needs BYDAY`);
  if (parts.BYHOUR === undefined) throw new Error(`"${schedule}": BYHOUR is required`);
  const weekdays = parts.BYDAY ? parts.BYDAY.split(",").map((code) => DAY_CODES.indexOf(code)) : ALL_DAYS;
  if (weekdays.includes(-1)) throw new Error(`"${schedule}": BYDAY takes plain day codes (MO,TU,…)`);
  const minutes = numbers(parts.BYMINUTE ?? "0", 0, 59, schedule);
  const hours = numbers(parts.BYHOUR, 0, 23, schedule);
  const sortedDays = [...new Set(weekdays)].sort((a, b) => a - b);
  const dayField = sortedDays.length === 7 ? "*" : sortedDays.join(",");
  return { cron: `${minutes.join(",")} ${hours.join(",")} * * ${dayField}`, minutes, hours, weekdays: sortedDays };
}

function numbers(list, min, max, schedule) {
  const values = list.split(",").map(Number);
  if (!values.every((value) => Number.isInteger(value) && value >= min && value <= max)) throw new Error(`"${schedule}": bad number in "${list}"`);
  return [...new Set(values)].sort((a, b) => a - b);
}

// The 5-field cron form: cron as given, an RRULE converted.
export function toCron(text) {
  return parseSchedule(text).cron;
}
