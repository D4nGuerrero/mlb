// API date ranges include both endpoints. Work in calendar days in the viewer's time zone.
export function recentDates(days, today = new Date()) {
  const start = new Date(today);
  start.setDate(start.getDate() - (days - 1));
  const format = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, '0')).join('-');
  return { startDate: format(start), endDate: format(today) };
}
