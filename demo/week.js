const REMINDER_SLOTS = [
  { hour: 9, minute: 0, index: 1 },
  { hour: 12, minute: 30, index: 2 },
  { hour: 15, minute: 0, index: 3 },
];
/** Reminders only fire Monday and Tuesday (local time). */
const REMINDER_WEEKDAYS = [1, 2];
const WEEKDAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function getLocalParts(date = new Date()) {
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()];
  return {
    weekday,
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes(),
    second: date.getSeconds(),
  };
}

function addDaysLocal(parts, days) {
  const date = new Date(parts.year, parts.month - 1, parts.day + days, 12, 0, 0, 0);
  return getLocalParts(date);
}

function dateIdFromParts(parts) {
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function makeLocalDate(year, month, day, hour = 0, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function getWorkWeekMondayParts(now = new Date(), weekOffset = 0) {
  const parts = getLocalParts(now);
  const weekday = WEEKDAY_INDEX[parts.weekday] ?? 1;
  let daysToMonday = 1 - weekday;
  if (weekday === 0) daysToMonday = 1;
  if (weekday === 6) daysToMonday = 2;
  const monday = addDaysLocal(parts, daysToMonday + weekOffset * 7);
  return { year: monday.year, month: monday.month, day: monday.day, weekday: "Mon" };
}

function getWeekId(now = new Date(), weekOffset = 0) {
  return dateIdFromParts(getWorkWeekMondayParts(now, weekOffset));
}

function shiftWeekId(weekId, weekOffset) {
  const [year, month, day] = weekId.split("-").map(Number);
  return dateIdFromParts(addDaysLocal({ year, month, day }, weekOffset * 7));
}

function formatWeekRange(weekId) {
  const [year, month, day] = weekId.split("-").map(Number);
  const start = new Date(year, month - 1, day);
  const end = new Date(year, month - 1, day + 6);
  const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short" });
  const startMonth = monthFmt.format(start);
  const endMonth = monthFmt.format(end);
  return startMonth === endMonth
    ? `${startMonth} ${start.getDate()} – ${end.getDate()}`
    : `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}`;
}

/** True when this week has a successful local save with non-zero Work Week hours. */
function weekHasEnteredTime(week) {
  if (!week?.savedAt) return false;
  const total = (week.projects || []).reduce((sum, project) => {
    const hours = project.hours || [];
    return sum + (Number(hours[0]) || 0);
  }, 0);
  return total > 0 || Number(week.sheetTotal) > 0;
}

/**
 * Next Mon/Tue reminder times in local time.
 * Returns { when, index, alarmName } up to `limit` upcoming slots.
 */
function getNextReminderTimes(now = new Date(), limit = 6) {
  const parts = getLocalParts(now);
  const times = [];

  for (let dayOffset = 0; dayOffset < 16 && times.length < limit; dayOffset++) {
    const day = addDaysLocal(parts, dayOffset);
    const weekday = WEEKDAY_INDEX[day.weekday] ?? -1;
    if (!REMINDER_WEEKDAYS.includes(weekday)) continue;

    for (const slot of REMINDER_SLOTS) {
      const when = makeLocalDate(day.year, day.month, day.day, slot.hour, slot.minute);
      if (when.getTime() <= now.getTime() + 15_000) continue;
      times.push({
        when,
        index: slot.index,
        alarmName: `reminder-${day.weekday.toLowerCase()}-${slot.index}`,
      });
      if (times.length >= limit) break;
    }
  }

  return times;
}

/** @deprecated use getNextReminderTimes */
function getNextMondayReminderTimes(now = new Date()) {
  return getNextReminderTimes(now, 3).map(({ when, index }) => ({ when, index }));
}

if (typeof globalThis !== "undefined") {
  globalThis.RosterWeek = {
    REMINDER_SLOTS,
    REMINDER_WEEKDAYS,
    getWeekId,
    shiftWeekId,
    formatWeekRange,
    weekHasEnteredTime,
    getNextReminderTimes,
    getNextMondayReminderTimes,
    getLocalParts,
  };
}
