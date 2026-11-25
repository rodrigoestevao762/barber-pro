import { getBrazilNow } from "@/lib/timezone";

const PT_MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const PT_WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export interface CalendarDayMeta {
  date: string; // YYYY-MM-DD
  day: number;
  dayLabel: string; // DD/MM
  weekday: string; // Dom..Sáb
}

export interface CalendarMonthInfo {
  monthKey: string; // YYYY-MM
  year: number;
  month: number;
  daysInMonth: number;
  monthLabel: string;
  firstDayStr: string;
  lastDayStr: string;
  queryStart: Date;
  queryEnd: Date;
  days: CalendarDayMeta[];
}

export function resolveMonthKey(monthParam?: string | null, dateParam?: string | null): string {
  const candidate = (monthParam || "").trim();
  if (/^\d{4}-\d{2}$/.test(candidate)) {
    const [, m] = candidate.split("-").map(Number);
    if (m >= 1 && m <= 12) return candidate;
  }

  const dateCandidate = (dateParam || "").trim().slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(dateCandidate)) {
    const [, m] = dateCandidate.split("-").map(Number);
    if (m >= 1 && m <= 12) return dateCandidate;
  }

  return getBrazilNow().date.slice(0, 7);
}

/**
 * Constroi metadados puros de calendario para um mes (YYYY-MM) sem risco de deslocamento por fuso horario.
 */
export function getCalendarMonthInfo(monthParam?: string | null, dateParam?: string | null): CalendarMonthInfo {
  const monthKey = resolveMonthKey(monthParam, dateParam);
  const [year, month] = monthKey.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");

  const firstDayStr = `${monthKey}-01`;
  const lastDayStr = `${monthKey}-${String(daysInMonth).padStart(2, "0")}`;

  // Janela alargada para busca no Postgres antes de filtrar exatamente pelo calendario do Brasil (-03:00)
  const queryStart = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0) - 12 * 60 * 60 * 1000);
  const queryEnd = new Date(Date.UTC(year, month - 1, daysInMonth, 23, 59, 59, 999) + 12 * 60 * 60 * 1000);

  const days: CalendarDayMeta[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dd = String(d).padStart(2, "0");
    const dow = new Date(Date.UTC(year, month - 1, d, 12, 0, 0)).getUTCDay();
    days.push({
      date: `${monthKey}-${dd}`,
      day: d,
      dayLabel: `${dd}/${mm}`,
      weekday: PT_WEEKDAYS[dow] || "",
    });
  }

  return {
    monthKey,
    year,
    month,
    daysInMonth,
    monthLabel: `${PT_MONTH_NAMES[month - 1] || mm} / ${year}`,
    firstDayStr,
    lastDayStr,
    queryStart,
    queryEnd,
    days,
  };
}
