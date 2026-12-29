const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const DAY_NAMES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const DAYS_IN_A_WEEK = 7;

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
    weekdays: [...new Set(expand(weekday.toUpperCase(), 0, DAYS_IN_A_WEEK, DAY_NAMES).map((day) => day % DAYS_IN_A_WEEK))].sort((a, b) => a - b),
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
  const dayField = sortedDays.length === DAYS_IN_A_WEEK ? "*" : sortedDays.join(",");
  return { cron: `${minutes.join(",")} ${hours.join(",")} * * ${dayField}`, minutes, hours, weekdays: sortedDays };
}

function numbers(list, min, max, schedule) {
  const values = list.split(",").map(Number);
  if (!values.every((value) => Number.isInteger(value) && value >= min && value <= max)) throw new Error(`"${schedule}": bad number in "${list}"`);
  return [...new Set(values)].sort((a, b) => a - b);
}

export function toCron(text) {
  return parseSchedule(text).cron;
}

const DAY_WORDS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONDAY_TO_FRIDAY = "1,2,3,4,5";
const HOURS_IN_A_DAY = 24;
const MINUTES_IN_AN_HOUR = 60;
const MOST_TIMES_WRITTEN_OUT = 3;

function twoDigits(number) {
  return String(number).padStart(2, "0");
}

function daysInWords(weekdays) {
  if (weekdays.length === DAYS_IN_A_WEEK) return "every day";
  if (weekdays.join(",") === MONDAY_TO_FRIDAY) return "Mon to Fri";
  return weekdays.map((day) => DAY_WORDS[day]).join(", ");
}

function hoursInWords(hours) {
  if (hours.length === HOURS_IN_A_DAY) return "";
  const inOneStretch = hours.every((hour, index) => hour === hours[0] + index);
  return inOneStretch ? `, ${twoDigits(hours[0])}:00 to ${twoDigits(hours.at(-1))}:59` : `, in the hours ${hours.join(", ")}`;
}

function stepThatFillsTheHour(minutes) {
  const step = minutes[1] - minutes[0];
  const fills = minutes[0] === 0 && MINUTES_IN_AN_HOUR % step === 0 && minutes.length === MINUTES_IN_AN_HOUR / step && minutes.every((minute, index) => minute === index * step);
  return fills ? step : 0;
}

function minutesInWords(minutes) {
  if (minutes.length === 1) return `Every hour at :${twoDigits(minutes[0])}`;
  const step = stepThatFillsTheHour(minutes);
  if (step === 1) return "Every minute";
  return step ? `Every ${step} minutes` : `At minutes ${minutes.join(", ")}`;
}

function capitalized(text) {
  return text[0].toUpperCase() + text.slice(1);
}

export function scheduleInWords(text) {
  const { minutes, hours, weekdays } = parseSchedule(text);
  const days = daysInWords(weekdays);
  if (minutes.length === 1 && hours.length <= MOST_TIMES_WRITTEN_OUT) {
    return `${capitalized(days)} at ${hours.map((hour) => `${twoDigits(hour)}:${twoDigits(minutes[0])}`).join(" and ")}`;
  }
  return `${minutesInWords(minutes)}${hoursInWords(hours)}, ${days}`;
}
