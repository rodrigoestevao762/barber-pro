import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { BARBERS, getBarberById } from "@/lib/barbers";
import { normalizeBarberId } from "@/lib/barber-availability";
import prisma from "@/lib/prisma";
import { getAppointmentsForDate } from "@/lib/appointments-store";
import {
  getAllBarbersScheduleForDateDB,
  getBarberDayScheduleDB,
  getClosedDatesForBarberDB,
  getUpcomingOpenDatesForBarberDB,
  setBarberDateClosedDB,
  setBarberDatesClosedDB,
  setBarberEarlyClosingTimeDB,
  setBarberGlobalAvailabilityDB,
  setBarberLunchBreakTimeDB,
} from "@/lib/barber-schedule";
import { addDaysYYYYMMDD, formatDateBrShort } from "@/lib/owner-shift";
import { checkDayStatus } from "@/lib/holidays";
import { getBrazilNow } from "@/lib/timezone";

export const dynamic = "force-dynamic";

function expandFutureDateRange(startDate: string, endDate?: string | null): string[] {
  const start = startDate.substring(0, 10);
  const end = (endDate || start).substring(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    return [];
  }
  if (end < start) {
    return [];
  }
  const dates: string[] = [];
  for (let i = 0; i < 31; i++) {
    const candidate = addDaysYYYYMMDD(start, i);
    dates.push(candidate);
    if (candidate >= end) break;
  }
  return dates;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const showAll = searchParams.get("all") === "true";
  const todayStr = getBrazilNow().date;
  const dateParam = searchParams.get("date") || todayStr;
  const cleanDate = dateParam.substring(0, 10);

  const dayStatus = checkDayStatus(cleanDate);
  const schedules = await getAllBarbersScheduleForDateDB(cleanDate);
  const [upcomingByBarber, closedDatesByBarber] = await Promise.all([
    Promise.all(BARBERS.map((b) => getUpcomingOpenDatesForBarberDB(b.id, todayStr, 8))),
    Promise.all(BARBERS.map((b) => getClosedDatesForBarberDB(b.id, todayStr))),
  ]);

  const barbersWithStatus = BARBERS.map((barber, idx) => {
    const schedule = schedules.find((s) => s.barberId === barber.id);
    const isGlobalAvailable = schedule ? schedule.isGlobalAvailable : true;
    const isDateClosed = schedule ? schedule.isDateClosed : false;
    const isFactoryDay = schedule ? schedule.isFactoryDay : false;
    const isEffectiveAvailable = schedule ? schedule.isEffectiveAvailable : true;
    const isAvailableOnDate = isEffectiveAvailable && !dayStatus.isClosed;
    const upcomingAvailableDates = upcomingByBarber[idx] || [];
    const scheduledDaysOff = closedDatesByBarber[idx] || [];

    return {
      ...barber,
      // Mantém o profissional listável para agendamento em datas futuras (especialmente na escala 4x4 do Dono),
      // indicando claramente se ele atende exatamente na data consultada vs próximo dia na barbearia.
      isAvailable: isGlobalAvailable,
      isAvailableOnDate,
      isGlobalAvailable,
      isDateClosed,
      isFactoryDay,
      shiftLabel: schedule?.shiftLabel || null,
      nextAvailableDate: upcomingAvailableDates[0]?.date || null,
      upcomingAvailableDates,
      scheduledDaysOff,
      earlyClosingTime: schedule?.earlyClosingTime || null,
      lunchBreakTime: schedule?.lunchBreakTime || null,
      defaultLunchBreakTime: schedule?.defaultLunchBreakTime || null,
      isLunchBreakFixed: schedule?.isLunchBreakFixed || false,
      hasLunchDateOverride: schedule?.hasLunchDateOverride || false,
      lunchBreakSlots: schedule?.lunchBreakSlots || [],
      queryDate: cleanDate,
    };
  });

  const payload = showAll
    ? barbersWithStatus
    : barbersWithStatus.filter((b) => b.isGlobalAvailable);

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
  });
}

export async function PATCH(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = session?.user?.role;
    const sessionBarberId = session?.user?.barberId ?? undefined;

    if (!session || (userRole !== "ADMIN" && userRole !== "BARBER")) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const body = await req.json();
    const {
      barberId,
      isAvailable,
      isGlobalAvailable,
      isDateClosed,
      date,
      dates,
      startDate,
      endDate,
      earlyClosingTime,
      lunchBreakTime,
      lunchBreakScope,
    } = body;

    const requestedBarberId = normalizeBarberId(barberId || sessionBarberId || "barbeiro-dono");
    const ownBarberId = sessionBarberId ? normalizeBarberId(sessionBarberId) : undefined;

    // RBAC: Barbeiro comum só pode gerenciar a própria escala e a própria pausa de almoço
    if (userRole === "BARBER") {
      if (!ownBarberId) {
        return NextResponse.json({ error: "Perfil de barbeiro não identificado." }, { status: 403 });
      }
      if (barberId && requestedBarberId !== ownBarberId) {
        return NextResponse.json(
          { error: "Você só pode alterar a sua própria escala e pausa para almoço." },
          { status: 403 }
        );
      }
    }

    const targetBarberId = userRole === "BARBER" && ownBarberId ? ownBarberId : requestedBarberId;
    const todayStr = getBrazilNow().date;
    const targetDate = (date || startDate || todayStr).substring(0, 10);

    // 1. Escala global / 4x4 do profissional (ex: toggle explícito ou chamada legada sem date)
    if (typeof isGlobalAvailable === "boolean") {
      await setBarberGlobalAvailabilityDB(targetBarberId, isGlobalAvailable);
    } else if (typeof isAvailable === "boolean" && !date && !dates && !startDate) {
      await setBarberGlobalAvailabilityDB(targetBarberId, isAvailable);
    }

    // 2. Folga / Fechamento pontual ou futuro (suporta data única, lista `dates` ou intervalo `startDate`..`endDate`)
    let mutatedDates: string[] = [];
    if (Array.isArray(dates) && dates.length > 0 && typeof isDateClosed === "boolean") {
      const validDates = dates
        .map((d: unknown) => String(d || "").substring(0, 10))
        .filter((d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d));
      if (validDates.length === 0) {
        return NextResponse.json({ error: "Informe ao menos uma data válida para folga." }, { status: 400 });
      }
      mutatedDates = await setBarberDatesClosedDB(targetBarberId, validDates, isDateClosed);
    } else if (startDate && typeof isDateClosed === "boolean") {
      const range = expandFutureDateRange(String(startDate), endDate ? String(endDate) : null);
      if (range.length === 0) {
        return NextResponse.json(
          { error: "Período de folga inválido (a data final deve ser igual ou posterior à inicial)." },
          { status: 400 }
        );
      }
      if (range.some((d) => d < todayStr)) {
        return NextResponse.json(
          { error: "Para folga futura, escolha datas a partir de hoje." },
          { status: 400 }
        );
      }
      mutatedDates = await setBarberDatesClosedDB(targetBarberId, range, isDateClosed);
    } else if (typeof isDateClosed === "boolean") {
      await setBarberDateClosedDB(targetBarberId, targetDate, isDateClosed);
      mutatedDates = [targetDate];
    } else if (typeof isAvailable === "boolean" && date) {
      await setBarberDateClosedDB(targetBarberId, targetDate, !isAvailable);
      mutatedDates = [targetDate];
    }

    // 3. Saída antecipada individual na data ("Sair antes")
    if (earlyClosingTime !== undefined) {
      await setBarberEarlyClosingTimeDB(targetBarberId, targetDate, earlyClosingTime || null);
    }

    // 4. Pausa para almoço individual ("default" = fixo diário, "date" = só na data)
    if (lunchBreakTime !== undefined) {
      const scope = lunchBreakScope === "date" ? "date" : "default";
      await setBarberLunchBreakTimeDB(targetBarberId, targetDate, lunchBreakTime || null, scope);
    }

    // 5. Aviso proativo caso já existam agendamentos marcados nas datas recém-fechadas
    let existingAppointmentsCount = 0;
    if (isDateClosed === true && mutatedDates.length > 0) {
      for (const d of mutatedDates) {
        let dayCount = 0;
        try {
          const startOfDay = new Date(`${d}T00:00:00-03:00`);
          const endOfDay = new Date(`${d}T23:59:59-03:00`);
          dayCount = await prisma.appointment.count({
            where: {
              barberId: targetBarberId,
              date: { gte: startOfDay, lte: endOfDay },
              status: { in: ["PENDING", "CONFIRMED", "RESCHEDULE_REQUESTED"] },
            },
          });
        } catch {
          dayCount = getAppointmentsForDate(d, targetBarberId).filter(
            (a) => a.status === "PENDING" || a.status === "CONFIRMED"
          ).length;
        }
        existingAppointmentsCount += dayCount;
      }
    }

    const [schedule, scheduledDaysOff] = await Promise.all([
      getBarberDayScheduleDB(targetBarberId, targetDate),
      getClosedDatesForBarberDB(targetBarberId, todayStr),
    ]);
    const barberInfo = getBarberById(targetBarberId);
    const dateBr = formatDateBrShort(targetDate);
    const isRangeAction = mutatedDates.length > 1;
    const rangeLabel = isRangeAction
      ? `${formatDateBrShort(mutatedDates[0])} a ${formatDateBrShort(mutatedDates[mutatedDates.length - 1])} (${mutatedDates.length} dias)`
      : dateBr;

    return NextResponse.json({
      success: true,
      barberId: targetBarberId,
      barberName: barberInfo?.name || "Profissional",
      date: targetDate,
      mutatedDates,
      scheduledDaysOff,
      existingAppointmentsCount,
      existingAppointmentsWarning:
        existingAppointmentsCount > 0
          ? `Atenção: já existe(m) ${existingAppointmentsCount} agendamento(s) ativo(s) nessa(s) data(s). Veja na Agenda se precisa avisar o cliente.`
          : null,
      isAvailable: schedule.isEffectiveAvailable,
      isGlobalAvailable: schedule.isGlobalAvailable,
      isDateClosed: schedule.isDateClosed,
      earlyClosingTime: schedule.earlyClosingTime,
      lunchBreakTime: schedule.lunchBreakTime,
      defaultLunchBreakTime: schedule.defaultLunchBreakTime,
      isLunchBreakFixed: schedule.isLunchBreakFixed,
      hasLunchDateOverride: schedule.hasLunchDateOverride,
      lunchBreakSlots: schedule.lunchBreakSlots,
      message:
        typeof isDateClosed === "boolean" && isDateClosed
          ? `Folga programada para ${barberInfo?.name || "Profissional"} em ${rangeLabel}.`
          : typeof isDateClosed === "boolean" && !isDateClosed
          ? `Agenda reaberta para ${barberInfo?.name || "Profissional"} em ${rangeLabel}.`
          : !schedule.isGlobalAvailable
          ? `${barberInfo?.name || "Profissional"} marcado como OFF na escala 4x4.`
          : `Escala individual de ${barberInfo?.name || "Profissional"} atualizada para ${dateBr}.`,
    });
  } catch (error) {
    console.error("Erro ao atualizar escala do barbeiro:", error);
    return NextResponse.json(
      { error: "Erro ao atualizar status do profissional" },
      { status: 500 }
    );
  }
}
