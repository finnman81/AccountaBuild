/** A year as marks: one row per month, one mark per day. Shared by "Your 2026" and the January 4 flow. */
export function yearMarks(year: number, width: number) {
  const cell = width / 31;
  const w = cell * 0.62;
  const h = cell * 1.5;
  const rowH = h + cell * 0.5;
  const f = (v: number) => v.toFixed(1);
  return {
    cell, w, h, rowH,
    height: 12 * rowH,
    /** Day of the year (0 = Jan 1) at this month and date. */
    index: (month: number, date: number) => Math.round((Date.UTC(year, month, date) - Date.UTC(year, 0, 1)) / 86_400_000),
    /** Marks of one month where `on` holds, as one path starting at the row's own top. */
    row: (month: number, on: (dayOfYear: number) => boolean) => {
      const first = Math.round((Date.UTC(year, month, 1) - Date.UTC(year, 0, 1)) / 86_400_000);
      const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      let d = '';
      for (let i = 0; i < count; i++) if (on(first + i)) d += `M${f(i * cell)} 0h${f(w)}v${f(h)}h${f(-w)}z`;
      return d;
    },
  };
}
