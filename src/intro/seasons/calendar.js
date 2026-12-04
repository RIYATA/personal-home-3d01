const pad = value => String(value).padStart(2, '0');

export function todayIso(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function dateFromIso(value) {
  const [year, month, day] = String(value || '').split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return new Date();
  return new Date(year, month - 1, day, 12);
}

export function isoFromDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function daysInYear(year) {
  return new Date(year, 1, 29).getMonth() === 1 ? 366 : 365;
}

export function dayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 1, 12);
  return Math.round((date - start) / 86400000) + 1;
}

export function dateForDayOfYear(year, day) {
  const next = new Date(year, 0, 1, 12);
  next.setDate(Math.max(1, Math.min(daysInYear(year), Number(day) || 1)));
  return next;
}

export function seasonStartDate(season, year = new Date().getFullYear()) {
  const starts = { spring: [1, 4], summer: [4, 6], autumn: [7, 7], winter: [10, 7] };
  const [month, day] = starts[season] || starts.spring;
  return isoFromDate(new Date(year, month, day, 12));
}

export function calendarLabel(date) {
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
}
