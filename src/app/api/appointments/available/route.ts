import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getAppointmentsForDate } from "@/lib/appointments-store";
import { normalizeBarberId } from "@/lib/barber-availability";
import {
  checkBarberDayStatusDB,
  getAllBarbersScheduleForDateDB,
  getBarberDayScheduleDB,
  getUpcomingOpenDatesForBarberDB,
} from "@/lib/barber-schedule";
import { OWNER_BARBER_ID } from "@/lib/owner-shift";
import { getBrazilNow, formatAptTimeToHHMM } from "@/lib/timezone";
import { checkDayStatus } from "@/lib/holidays";
import {
  MR_BASTOS_WORK_HOURS,
  doesBookingOccupySlot,
  hasWalkInSlotEnded,
  toMinutes,
} from "@/lib/mrbastos-slots";

export const dynamic = "force-dynamic";

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
  });
}

// Horário de funcionamento oficial Mr. Bastos: Segunda a Sábado 08h às 20h
const WORK_HOURS = [...MR_BASTOS_WORK_HOURS];

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const dateParam = searchParams.get("date");
    const barberId = searchParams.get("barberId");
    const includeSlotStatuses =
      searchParams.get("includeSlotStatuses") === "true" ||
      searchParams.get("includePast") === "true";

    if (!dateParam) {
      return NextResponse.json({ error: "Data não informada" }, { status: 400 });
    }

    const cleanDateStr = dateParam.substring(0, 10);
    const brazilNow = getBrazilNow();

    // 1. Verificação de Domingo e Feriados Oficiais (Alagoinhas - BA e Nacionais)
    const dayStatus = checkDayStatus(cleanDateStr);
    if (dayStatus.isClosed && !includeSlotStatuses) {
      const targetForNext =
        barberId && barberId !== "qualquer" && barberId !== "all"
          ? normalizeBarberId(barberId)
          : OWNER_BARBER_ID;
      const upcoming = await getUpcomingOpenDatesForBarberDB(targetForNext, cleanDateStr, 6);
      return jsonNoStore({
        availableTimes: [],
        isClosed: true,
        isSunday: dayStatus.isSunday || false,
        isHoliday: dayStatus.isHoliday || false,
        isBarberOff: false,
        reason: dayStatus.reason,
        nextAvailableDate: upcoming[0]?.date || null,
        upcomingAvailableDates: upcoming,
      });
    }

    // 2. Se a data for no passado (antes de hoje no Brasil), não há horários livres
    if (cleanDateStr < brazilNow.date && !includeSlotStatuses) {
      return jsonNoStore({ availableTimes: [] });
    }

    // 3. Coleta todos os agendamentos ativos do dia (PostgreSQL + Store local em disco/memória)
    const startOfDay = new Date(`${cleanDateStr}T00:00:00-03:00`);
    const endOfDay = new Date(`${cleanDateStr}T23:59:59-03:00`);

    const bookedByBarber = new Map<string, Set<string>>();
    const recordBooking = (bId: string, timeStr: string) => {
      const norm = normalizeBarberId(bId);
      if (!bookedByBarber.has(norm)) bookedByBarber.set(norm, new Set());
      bookedByBarber.get(norm)!.add(timeStr);
    };

    try {
      const dbApts = await prisma.appointment.findMany({
        where: {
          date: { gte: startOfDay, lte: endOfDay },
          status: { notIn: ["CANCELLED"] },
        },
        select: { date: true, barberId: true },
      });
      for (const apt of dbApts) {
        recordBooking(apt.barberId || "barbeiro-dono", formatAptTimeToHHMM(apt.date));
      }
    } catch (_) {
      // Silencioso: fallback para store local abaixo
    }

    const storedApts = getAppointmentsForDate(cleanDateStr, null);
    for (const apt of storedApts) {
      if (apt.status !== "CANCELLED") {
        recordBooking(apt.barberId, formatAptTimeToHHMM(apt.date));
      }
    }

    // 4A. Barbeiro específico selecionado: aplica escala, saída antecipada e pausa de almoço INDIVIDUAIS
    if (barberId && barberId !== "qualquer" && barberId !== "all") {
      const normBarberId = normalizeBarberId(barberId);
      const barberDayCheck = await checkBarberDayStatusDB(normBarberId, cleanDateStr);
      const upcomingAvailableDates = await getUpcomingOpenDatesForBarberDB(
        normBarberId,
        brazilNow.date,
        8
      );
      if (barberDayCheck.isClosed && !includeSlotStatuses) {
        const upcomingFromDate = await getUpcomingOpenDatesForBarberDB(
          normBarberId,
          cleanDateStr,
          6
        );
        return jsonNoStore({
          availableTimes: [],
          isClosed: true,
          isSunday: false,
          isHoliday: false,
          isBarberOff: true,
          isFactoryDay: Boolean(barberDayCheck.isFactoryDay),
          barberId: normBarberId,
          reason: barberDayCheck.reason,
          nextAvailableDate: upcomingFromDate[0]?.date || null,
          upcomingAvailableDates: upcomingAvailableDates,
        });
      }

      const schedule = await getBarberDayScheduleDB(normBarberId, cleanDateStr);
      const barberBooked = bookedByBarber.get(normBarberId) || new Set<string>();
      const bookedTimes = Array.from(barberBooked);
      const isPastDate = cleanDateStr < brazilNow.date;
      const isClosedDayForBarber = dayStatus.isClosed || barberDayCheck.isClosed;

      const slotStatuses = WORK_HOURS.map((time) => {
        const isBooked = bookedTimes.some((bt) =>
          doesBookingOccupySlot(bt, time, WORK_HOURS)
        );
        const isLunch = schedule.lunchBreakSlots.includes(time);
        const isEarlyClosed = Boolean(schedule.earlyClosingTime && time > schedule.earlyClosingTime);
        // Regra igual ao LAS:
        // - Agendamento online: precisa ser horário estritamente futuro (toMinutes(time) > toMinutes(now))
        // - Lançamento balcão/barbeiro (includeSlotStatuses=true): janela fica aberta até os 59:59 da hora do slot
        const isPublicPastSlot =
          isPastDate ||
          (cleanDateStr === brazilNow.date && toMinutes(time) <= toMinutes(brazilNow.time));
        const isWalkInPastSlot =
          isPastDate ||
          (cleanDateStr === brazilNow.date &&
            hasWalkInSlotEnded(time, brazilNow.time, WORK_HOURS));
        const isPastSlot = includeSlotStatuses ? isWalkInPastSlot : isPublicPastSlot;

        let status: "available" | "booked" | "past" | "lunch" | "closed" = "available";
        if (isBooked) status = "booked";
        else if (isPastSlot) status = "past";
        else if (isClosedDayForBarber || isEarlyClosed) status = "closed";
        else if (isLunch) status = "lunch";

        return {
          time,
          status,
          // Somente horários dentro da janela permitida, abertos, fora do almoço e não ocupados podem ser selecionados
          isSelectable: status === "available",
          isLunch,
          isBooked,
          isPast: isPastSlot,
          isClosed: isClosedDayForBarber || isEarlyClosed,
        };
      });

      const availableTimes = slotStatuses
        .filter((s) => s.status === "available")
        .map((s) => s.time);

      return jsonNoStore({
        availableTimes,
        ...(includeSlotStatuses
          ? {
              slotStatuses,
              isBarberDayClosed: barberDayCheck.isClosed,
              dayClosedReason: dayStatus.reason || barberDayCheck.reason,
            }
          : {}),
        isClosed: dayStatus.isClosed || barberDayCheck.isClosed,
        isBarberOff: barberDayCheck.isClosed,
        isFactoryDay: Boolean(barberDayCheck.isFactoryDay || schedule.isFactoryDay),
        shiftLabel: schedule.shiftLabel,
        nextAvailableDate: upcomingAvailableDates[0]?.date || null,
        upcomingAvailableDates,
        barberId: normBarberId,
        earlyClosingTime: schedule.earlyClosingTime,
        lunchBreakTime: schedule.lunchBreakTime,
        lunchBreakSlots: schedule.lunchBreakSlots,
        isLunchBreakFixed: schedule.isLunchBreakFixed,
      });
    }

    // 4B. "Qualquer Profissional": horário é livre se ao menos um barbeiro ativo não estiver em almoço, fora ou ocupado
    const allSchedules = await getAllBarbersScheduleForDateDB(cleanDateStr);
    const activeSchedules = allSchedules.filter((s) => s.isEffectiveAvailable);

    if (activeSchedules.length === 0) {
      return jsonNoStore({
        availableTimes: [],
        isClosed: true,
        isBarberOff: true,
        reason: "Nenhum profissional disponível para agendamentos nesta data.",
      });
    }

    const availableTimes = WORK_HOURS.filter((time) => {
      if (cleanDateStr < brazilNow.date) {
        return false;
      }
      if (cleanDateStr === brazilNow.date) {
        const closedForNow = includeSlotStatuses
          ? hasWalkInSlotEnded(time, brazilNow.time, WORK_HOURS)
          : toMinutes(time) <= toMinutes(brazilNow.time);
        if (closedForNow) return false;
      }

      return activeSchedules.some((sched) => {
        if (sched.earlyClosingTime && time > sched.earlyClosingTime) return false;
        if (sched.lunchBreakSlots.includes(time)) return false;
        const barberBooked = Array.from(bookedByBarber.get(sched.barberId) || []);
        return !barberBooked.some((bt) => doesBookingOccupySlot(bt, time, WORK_HOURS));
      });
    });

    return jsonNoStore({
      availableTimes,
      isClosed: false,
      isBarberOff: false,
    });
  } catch (error) {
    console.error("Erro ao buscar horários disponíveis:", error);
    return NextResponse.json({ error: "Erro ao buscar horários" }, { status: 500 });
  }
}
