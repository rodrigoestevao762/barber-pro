import { checkDayStatus } from "@/lib/holidays";

/**
 * Escala automática 4x4 do proprietário Mr. Bastos (barbeiro-dono):
 * - Em 02/12/2026 (quarta-feira) finalizou o bloco de 4 dias na fábrica.
 * - Ciclo de 8 dias iniciando em 03/12/2026 (quinta-feira):
 *   - Dias 0, 1, 2, 3 -> Folga da fábrica = atende na Barbearia (exceto domingos e feriados)
 *   - Dias 4, 5, 6, 7 -> Turno na Fábrica = indisponível na Barbearia
 */
export const OWNER_BARBER_ID = "barbeiro-dono";
export const OWNER_4X4_ANCHOR_DATE = "2026-12-03";

export interface OwnerShiftStatus {
  date: string;
  cycleDay: number; // 0..3 Barbearia (folga fábrica), 4..7 Fábrica
  isBarbershopShiftDay: boolean;
  isFactoryDay: boolean;
  isOpenBarbershopDay: boolean; // true somente quando está na folga da fábrica E não é domingo/feriado
  dayBlockIndex: number; // 1..4 dentro do bloco atual
  shiftLabel: string;
}

const WEEKDAY_SHORT_PT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function toUtcDayIndex(dateStr: string): number {
  const clean = dateStr.substring(0, 10);
  const [yStr, mStr, dStr] = clean.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!y || !m || !d) return 0;
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function addDaysYYYYMMDD(dateStr: string, offsetDays: number): string {
  const clean = dateStr.substring(0, 10);
  const [yStr, mStr, dStr] = clean.split("-");
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) + offsetDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDateBrShort(dateStr: string): string {
  const clean = dateStr.substring(0, 10);
  const [y, m, d] = clean.split("-");
  return `${d}/${m}/${y}`;
}

export function getWeekdayShortPt(dateStr: string): string {
  const clean = dateStr.substring(0, 10);
  const [y, m, d] = clean.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return WEEKDAY_SHORT_PT[dow] || "";
}

/**
 * Calcula exatamente o status da escala 4x4 do Mr. Bastos em qualquer data YYYY-MM-DD.
 */
export function getOwnerShift4x4(dateStr: string): OwnerShiftStatus {
  const cleanDate = dateStr.substring(0, 10);
  const diffDays = toUtcDayIndex(cleanDate) - toUtcDayIndex(OWNER_4X4_ANCHOR_DATE);
  const cycleDay = ((diffDays % 8) + 8) % 8;

  const isFactoryDay = cycleDay >= 4;
  const isBarbershopShiftDay = !isFactoryDay;
  const dayBlockIndex = isBarbershopShiftDay ? cycleDay + 1 : cycleDay - 3;
  const holidayCheck = checkDayStatus(cleanDate);
  const isOpenBarbershopDay = isBarbershopShiftDay && !holidayCheck.isClosed;

  let shiftLabel = `Na Barbearia (${dayBlockIndex}º de 4 dias)`;
  if (isFactoryDay) {
    shiftLabel = `Na Fábrica (${dayBlockIndex}º de 4 dias)`;
  } else if (holidayCheck.isClosed) {
    shiftLabel = holidayCheck.isSunday
      ? "Folga da fábrica · Domingo (fechado)"
      : `Folga da fábrica · ${holidayCheck.reason || "Feriado"}`;
  }

  return {
    date: cleanDate,
    cycleDay,
    isBarbershopShiftDay,
    isFactoryDay,
    isOpenBarbershopDay,
    dayBlockIndex,
    shiftLabel,
  };
}

export interface UpcomingBarbershopDate {
  date: string;
  dateBr: string;
  shortBr: string;
  weekday: string;
}

/**
 * Lista os próximos dias disponíveis de atendimento para Mr. Bastos (escala 4x4, sem domingos/feriados e sem folgas pontuais)
 * ou para outro barbeiro da casa (sem domingos/feriados e sem folgas pontuais).
 */
export function getUpcomingOpenDatesForBarber(
  barberId: string,
  fromDateStr: string,
  count = 6,
  isManuallyClosed?: (dateStr: string) => boolean
): UpcomingBarbershopDate[] {
  const results: UpcomingBarbershopDate[] = [];
  const start = fromDateStr.substring(0, 10);

  for (let offset = 0; offset < 45 && results.length < count; offset++) {
    const candidate = addDaysYYYYMMDD(start, offset);
    const holidayCheck = checkDayStatus(candidate);
    if (holidayCheck.isClosed) continue;

    if (barberId === OWNER_BARBER_ID) {
      const shift = getOwnerShift4x4(candidate);
      if (!shift.isOpenBarbershopDay) continue;
    }

    if (isManuallyClosed && isManuallyClosed(candidate)) continue;

    const [y, m, d] = candidate.split("-");
    results.push({
      date: candidate,
      dateBr: `${d}/${m}/${y}`,
      shortBr: `${d}/${m}`,
      weekday: getWeekdayShortPt(candidate),
    });
  }

  return results;
}
