// Reads a job's schedule (a 5-field cron or a simple RRULE) and converts it for
// schedulers that understand only one of them.
//
// Supported: cron with `*`, `*/n`, `a`, `a-b`, `a-b/n` and lists in the minute, hour
// and weekday fields (day of month and month must be `*` for anything but cron
// itself); RRULE with FREQ=DAILY or WEEKLY, BYDAY (plain day codes), BYHOUR and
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
  const [minute, hour, dayOfMonth, month, weekday] = fields;
  return {
    cron: schedule,
    minutes: expand(minute, 0, 59),
    hours: expand(hour, 0, 23),
    weekdays: [...new Set(expand(weekday.toUpperCase(), 0, 7, DAY_NAMES).map((day) => day % 7))].sort((a, b) => a - b),
    everyDayOfMonth: dayOfMonth === "*" && month === "*",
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
  return { cron: `${minutes.join(",")} ${hours.join(",")} * * ${dayField}`, minutes, hours, weekdays: sortedDays, everyDayOfMonth: true };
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

// Start times for a scheduler that takes fixed times of day plus an optional
// repetition (Windows Task Scheduler). Evenly spaced minutes over consecutive hours
// become one start with a repetition; anything else one start per time of day.
// -> [{ hour, minute, repeatMinutes?, durationMinutes? }], weekdays
export function toDailyStarts(text) {
  const parsed = parseSchedule(text);
  if (!parsed.everyDayOfMonth) throw new Error(`"${text}": day-of-month and month fields aren't supported here; make this job by hand`);
  const { minutes, hours } = parsed;
  const step = evenStep(minutes);
  if (hours.length > 1 && step && 60 % step === 0 && minutes.length === 60 / step && isConsecutive(hours)) {
    const first = hours[0] * 60 + minutes[0];
    const last = hours.at(-1) * 60 + minutes.at(-1);
    return { weekdays: parsed.weekdays, starts: [{ hour: hours[0], minute: minutes[0], repeatMinutes: step, durationMinutes: last - first + 1 }] };
  }
  const starts = hours.flatMap((hour) => minutes.map((minute) => ({ hour, minute })));
  return { weekdays: parsed.weekdays, starts };
}

function evenStep(values) {
  if (values.length < 2) return values.length === 1 ? 60 : 0;
  const step = values[1] - values[0];
  return values.every((value, index) => index === 0 || value - values[index - 1] === step) ? step : 0;
}

function isConsecutive(values) {
  return values.every((value, index) => index === 0 || value === values[index - 1] + 1);
}

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
