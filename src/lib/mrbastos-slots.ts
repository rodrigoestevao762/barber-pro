/**
 * Regras oficiais de grade de horários da Mr. Bastos Barbearia.
 * - Agendamento público exige horário ainda não iniciado (`toMinutes(slot) > toMinutes(now)`).
 * - Cliente Balcão permite lançar um atendimento até o fim da janela daquele horário (59:59).
 */

export const MR_BASTOS_WORK_HOURS = [
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "12:00",
  "13:00",
  "14:00",
  "15:00",
  "16:00",
  "17:00",
  "18:00",
  "19:00",
  "20:00",
];

export function toMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || "00:00")
    .split(":")
    .map((n) => parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

export function getSlotWindowEndMinutes(
  slot: string,
  orderedSlots: readonly string[] = MR_BASTOS_WORK_HOURS
): number {
  const idx = orderedSlots.indexOf(slot);
  if (idx !== -1 && idx < orderedSlots.length - 1) {
    return toMinutes(orderedSlots[idx + 1]);
  }
  return toMinutes(slot) + 60;
}

/**
 * Verifica se um atendimento registrado às `bookedHHMM` ocupa o horário oficial `slot` (ex.: 15:20 ocupa 15:00).
 */
export function doesBookingOccupySlot(
  bookedHHMM: string,
  slot: string,
  orderedSlots: readonly string[] = MR_BASTOS_WORK_HOURS
): boolean {
  if (!bookedHHMM || !slot) return false;
  if (bookedHHMM === slot) return true;

  const bookedMin = toMinutes(bookedHHMM);
  const slotStart = toMinutes(slot);
  const slotEnd = getSlotWindowEndMinutes(slot, orderedSlots);

  return bookedMin >= slotStart && bookedMin < slotEnd;
}

/**
 * Para o Cliente Balcão, a janela de um horário permanece liberada até os 59:59 daquela hora
 * (ex.: às 15:59 o horário das 15:00 vai até 16:00 e ainda pode ser lançado no balcão;
 * ao virar 16:00, o horário das 15:00 encerra como passado).
 */
export function hasWalkInSlotEnded(
  timeHHMM: string,
  currentHHMM: string,
  orderedSlots: readonly string[] = MR_BASTOS_WORK_HOURS
): boolean {
  if (!timeHHMM || !currentHHMM) return false;
  const targetMin = toMinutes(timeHHMM);
  const nowMin = toMinutes(currentHHMM);

  const matchingSlot = orderedSlots.find((s) =>
    doesBookingOccupySlot(timeHHMM, s, orderedSlots)
  );
  const windowEndMin = matchingSlot
    ? getSlotWindowEndMinutes(matchingSlot, orderedSlots)
    : targetMin + 60;

  return windowEndMin <= nowMin;
}
