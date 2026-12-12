import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { BARBERS, getBarberById } from "@/lib/barbers";
import { OFFICIAL_SERVICES } from "@/lib/services";
import { addStoredAppointment, getAppointmentsForDate } from "@/lib/appointments-store";
import { upsertStoredUser } from "@/lib/users-store";
import { normalizeBarberId } from "@/lib/barber-availability";
import { checkBarberDayStatusDB, getBarberDayScheduleDB } from "@/lib/barber-schedule";
import {
  formatAptTimeToHHMM,
  getBrazilDateAndTimeString,
  getBrazilNow,
  parseBrazilDateTime,
} from "@/lib/timezone";
import { checkDayStatus } from "@/lib/holidays";
import { enrichAppointmentWithExtras } from "@/lib/appointment-extras";
import {
  MR_BASTOS_WORK_HOURS,
  doesBookingOccupySlot,
  hasWalkInSlotEnded,
  toMinutes,
} from "@/lib/mrbastos-slots";
import {
  sendAppointmentConfirmationEmail,
  sendNewBookingNotificationToBarber,
} from "@/lib/resend";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const {
      serviceId,
      barberId: rawBarberId,
      date,
      isWalkIn,
      skipSlotBlock,
      clientName,
      clientEmail,
      clientPhone,
      clientPassword,
      status: reqStatus,
      paymentMethod,
    } = body;

    const appointmentStatus = reqStatus || (isWalkIn ? "COMPLETED" : "PENDING");

    // 1. Identifica o serviço oficial correspondente
    const matchedService =
      OFFICIAL_SERVICES.find(
        (s) => s.id === serviceId || s.name.toLowerCase() === String(serviceId).toLowerCase()
      ) || OFFICIAL_SERVICES[0];

    // Validação de data/hora no fuso brasileiro
    const appointmentDate = parseBrazilDateTime(date);
    const requestedBrazil = getBrazilDateAndTimeString(appointmentDate);

    // 2. Identifica e valida o Barbeiro Oficial (com suporte a "qualquer")
    let assignedBarber =
      rawBarberId && rawBarberId !== "qualquer" && rawBarberId !== "all"
        ? getBarberById(rawBarberId) || BARBERS[0]
        : undefined;

    const brazilNow = getBrazilNow();
    const isRetroactiveCashEntry = Boolean(isWalkIn && skipSlotBlock);

    if (isRetroactiveCashEntry) {
      // Lançamento direto no caixa de atendimento já realizado: permitido apenas para hoje ou datas passadas (ex: sábado/ontem)
      if (requestedBrazil.date > brazilNow.date) {
        return NextResponse.json(
          { error: "Para datas futuras, selecione um horário livre na agenda." },
          { status: 400 }
        );
      }
      if (!assignedBarber) {
        assignedBarber = BARBERS[0];
      }
    } else {
      // 2.1 Validação de Domingo e Feriado (Alagoinhas - BA + Nacionais)
      const dayCheck = checkDayStatus(requestedBrazil.date);
      if (dayCheck.isClosed) {
        return NextResponse.json({ error: dayCheck.reason }, { status: 400 });
      }

      // 2.2 Validação contra horário passado:
      // - Cliente online: precisa ser horário estritamente futuro (toMinutes(time) > toMinutes(now))
      // - Barbeiro/Balcão: regra igual ao LAS — janela permanece aberta até os 59:59 da hora do slot
      const isWalkInSlotBooking = Boolean(isWalkIn);
      const isPast =
        requestedBrazil.date < brazilNow.date ||
        (requestedBrazil.date === brazilNow.date &&
          (isWalkInSlotBooking
            ? hasWalkInSlotEnded(requestedBrazil.time, brazilNow.time, MR_BASTOS_WORK_HOURS)
            : toMinutes(requestedBrazil.time) <= toMinutes(brazilNow.time)));

      if (isPast) {
        return NextResponse.json(
          { error: "Não é possível selecionar um horário cuja janela já encerrou. Escolha outro horário livre ou lance como atendimento já realizado." },
          { status: 400 }
        );
      }

      // 2.3 Coleta agendamentos ativos na data para checagem de conflito por janela de slot / escolha automática
      const startOfDay = new Date(`${requestedBrazil.date}T00:00:00-03:00`);
      const endOfDay = new Date(`${requestedBrazil.date}T23:59:59-03:00`);
      const bookedTimesByBarber = new Map<string, string[]>();
      const recordBusyTime = (bId: string | null | undefined, hhmm: string) => {
        const norm = normalizeBarberId(bId);
        const list = bookedTimesByBarber.get(norm) || [];
        list.push(hhmm);
        bookedTimesByBarber.set(norm, list);
      };
      const isBarberBusyAtTime = (bId: string, timeStr: string) => {
        const times = bookedTimesByBarber.get(normalizeBarberId(bId)) || [];
        return times.some(
          (bt) =>
            doesBookingOccupySlot(bt, timeStr, MR_BASTOS_WORK_HOURS) ||
            doesBookingOccupySlot(timeStr, bt, MR_BASTOS_WORK_HOURS)
        );
      };

      try {
        const dbApts = await prisma.appointment.findMany({
          where: {
            date: { gte: startOfDay, lte: endOfDay },
            status: { notIn: ["CANCELLED"] },
          },
          select: { date: true, barberId: true },
        });
        for (const a of dbApts) {
          recordBusyTime(a.barberId, formatAptTimeToHHMM(a.date));
        }
      } catch {
        // Fallback no store local abaixo
      }

      for (const a of getAppointmentsForDate(requestedBrazil.date, null)) {
        if (a.status !== "CANCELLED") {
          recordBusyTime(a.barberId, formatAptTimeToHHMM(a.date));
        }
      }

      if (!assignedBarber) {
        // "Qualquer Profissional": escolhe o primeiro barbeiro ativo, fora do almoço e livre
        for (const candidate of BARBERS) {
          const bStatus = await checkBarberDayStatusDB(candidate.id, requestedBrazil.date);
          if (bStatus.isClosed) continue;

          const bSchedule = await getBarberDayScheduleDB(candidate.id, requestedBrazil.date);
          if (bSchedule.earlyClosingTime && requestedBrazil.time > bSchedule.earlyClosingTime) {
            continue;
          }
          if (bSchedule.lunchBreakSlots.includes(requestedBrazil.time)) {
            continue;
          }
          if (isBarberBusyAtTime(candidate.id, requestedBrazil.time)) {
            continue;
          }

          assignedBarber = candidate;
          break;
        }

        if (!assignedBarber) {
          return NextResponse.json(
            { error: "Nenhum profissional está disponível exatamente neste horário (pausa de almoço, escala ou horário ocupado). Escolha outro horário." },
            { status: 400 }
          );
        }
      } else {
        // 2.4 Barbeiro específico selecionado: valida escala 4x4, folga na data, sair antes, almoço individual e conflito
        const barberCheck = await checkBarberDayStatusDB(assignedBarber.id, requestedBrazil.date);
        if (barberCheck.isClosed) {
          return NextResponse.json({ error: barberCheck.reason }, { status: 400 });
        }

        const barberSchedule = await getBarberDayScheduleDB(assignedBarber.id, requestedBrazil.date);
        if (barberSchedule.earlyClosingTime && requestedBrazil.time > barberSchedule.earlyClosingTime) {
          return NextResponse.json(
            {
              error: `${assignedBarber.name} encerrou os atendimentos às ${barberSchedule.earlyClosingTime} nesta data.`,
            },
            { status: 400 }
          );
        }

        if (barberSchedule.lunchBreakSlots.includes(requestedBrazil.time)) {
          return NextResponse.json(
            {
              error: `${assignedBarber.name} está em pausa para o almoço às ${requestedBrazil.time}. Por favor, escolha outro horário.`,
            },
            { status: 400 }
          );
        }

        if (isBarberBusyAtTime(assignedBarber.id, requestedBrazil.time)) {
          return NextResponse.json(
            {
              error: `Este horário (${requestedBrazil.time}) já está ocupado na agenda de ${assignedBarber.name}.`,
            },
            { status: 409 }
          );
        }
      }
    }

    const rawPhone = (clientPhone || "").trim();
    const cleanPhoneRaw = rawPhone.replace(/\D/g, "");
    const isPlaceholderWalkInPhone = Boolean(
      isWalkIn && (cleanPhoneRaw === "75988880000" || cleanPhoneRaw === "5575988880000")
    );
    const cleanPhone = isPlaceholderWalkInPhone ? "" : cleanPhoneRaw;
    const formattedEmail = clientEmail ? clientEmail.trim().toLowerCase() : null;
    const rawPassword = clientPassword ? String(clientPassword).trim() : "";
    const isUnregisteredWalkIn = Boolean(isWalkIn && !formattedEmail && !cleanPhone);
    const resolvedWalkInName = isUnregisteredWalkIn
      ? clientName?.trim() || "Cliente Balcão"
      : null;

    // 3. Apenas clientes realmente cadastrados são salvos na carteira local de usuários;
    // clientes avulsos de balcão não são gravados no cadastro de clientes para não consumir o banco.
    const persistentClient = isUnregisteredWalkIn
      ? {
          id: "balcao-sistema",
          name: resolvedWalkInName || "Cliente Balcão",
          email: "balcao@sistema.mrbastos.com.br",
          phone: null,
        }
      : upsertStoredUser({
          name: clientName?.trim() || "Cliente VIP",
          email:
            formattedEmail || `${cleanPhone || `cliente-${Date.now()}`}@cliente.mrbastos.com.br`,
          phone: cleanPhone || rawPhone || null,
          passwordHash: await bcrypt.hash(rawPassword || "123", 10),
          role: "CLIENT",
        });

    const finalPaymentMethod = paymentMethod || (isWalkIn ? "DINHEIRO" : "PIX");
    const generatedAptId = `apt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      let dbClient = null;
      let dbAppointment = null;
      // 4. Sincroniza Barbeiro no PostgreSQL
      try {
        await prisma.barber.upsert({
          where: { id: assignedBarber.id },
          update: {
            name: assignedBarber.name,
            commissionRate: assignedBarber.commissionRate,
          },
          create: {
            id: assignedBarber.id,
            name: assignedBarber.name,
            commissionRate: assignedBarber.commissionRate,
          },
        });
      } catch (barberErr) {
        console.warn("Aviso ao sincronizar barbeiro no banco:", barberErr);
      }

      // 5. Garante que o Serviço existe no PostgreSQL
      let finalServiceId: string = matchedService.id;
      try {
        const existingService = await prisma.service.findFirst({
          where: {
            OR: [
              { id: serviceId },
              { name: { equals: matchedService.name, mode: "insensitive" } },
            ],
          },
        });

        if (existingService) {
          finalServiceId = existingService.id;
        } else {
          const newService = await prisma.service.upsert({
            where: { id: matchedService.id },
            update: {
              name: matchedService.name,
              price: matchedService.price,
              duration: matchedService.duration,
            },
            create: {
              id: matchedService.id,
              name: matchedService.name,
              description: matchedService.description,
              price: matchedService.price,
              duration: matchedService.duration,
            },
          });
          finalServiceId = newService.id;
        }
      } catch (servErr) {
        console.warn("Aviso ao sincronizar serviço no banco:", servErr);
        const fallbackServ = await prisma.service.findFirst();
        if (fallbackServ) finalServiceId = fallbackServ.id;
      }

      // 6. Busca ou cria Cliente no PostgreSQL
      // Para cliente balcão avulso (sem cadastro), reutiliza UMA única conta técnica do sistema ("WALKIN")
      // para não criar novos registros de usuário no banco de dados.
      if (isUnregisteredWalkIn) {
        dbClient = await prisma.user.upsert({
          where: { email: "balcao@sistema.mrbastos.com.br" },
          update: {},
          create: {
            name: "Cliente Balcão",
            email: "balcao@sistema.mrbastos.com.br",
            phone: null,
            password: null,
            role: "WALKIN",
          },
        });
      } else {
        const hashedPassword = await bcrypt.hash(rawPassword || "123", 10);
        const existingClient = await prisma.user.findFirst({
          where: {
            OR: [
              ...(formattedEmail ? [{ email: formattedEmail }] : []),
              ...(cleanPhone
                ? [
                    { phone: cleanPhone },
                    { phone: cleanPhone.startsWith("55") ? cleanPhone.slice(2) : `55${cleanPhone}` },
                  ]
                : []),
            ],
          },
        });

        if (existingClient) {
          dbClient = existingClient;
          const updateData: { email?: string; name?: string; password?: string } = {};
          if (formattedEmail && (!dbClient.email || dbClient.email !== formattedEmail)) {
            updateData.email = formattedEmail;
          }
          if (clientName && (!dbClient.name || dbClient.name === "Cliente")) {
            updateData.name = clientName.trim();
          }
          if (rawPassword && rawPassword !== "123") {
            updateData.password = hashedPassword;
          }
          if (Object.keys(updateData).length > 0) {
            try {
              dbClient = await prisma.user.update({
                where: { id: dbClient.id },
                data: updateData,
              });
            } catch (_) {}
          }
        } else {
          try {
            dbClient = await prisma.user.create({
              data: {
                name: clientName?.trim() || "Cliente",
                phone: cleanPhone || null,
                email: formattedEmail || null,
                password: hashedPassword,
                role: "CLIENT",
              },
            });
          } catch (createErr) {
            console.warn("Conflito ao criar cliente, buscando existente:", createErr);
            dbClient = await prisma.user.findFirst({
              where: {
                OR: [
                  ...(formattedEmail ? [{ email: formattedEmail }] : []),
                  ...(cleanPhone ? [{ phone: cleanPhone }] : []),
                ],
              },
            });
          }
        }
      }

      if (!dbClient) {
        dbClient = await prisma.user.findFirst();
      }
      if (!dbClient) {
        throw new Error("Cliente não encontrado para gravação no banco");
      }

      // 7. Grava o agendamento no PostgreSQL
      const createdAppointment = await prisma.appointment.create({
        data: {
          date: appointmentDate,
          serviceId: finalServiceId,
          userId: dbClient.id,
          barberId: assignedBarber.id,
          status: appointmentStatus,
          walkInName: resolvedWalkInName,
        },
        include: {
          service: true,
          user: true,
          barber: true,
        },
      });
      dbAppointment = enrichAppointmentWithExtras(createdAppointment);

      // 8. Sincroniza também no store local/disco para contingência e forma de pagamento
      addStoredAppointment({
        id: dbAppointment.id,
        date: appointmentDate.toISOString(),
        barberId: assignedBarber.id,
        service: {
          id: matchedService.id,
          name: matchedService.name,
          price: matchedService.price,
          duration: matchedService.duration,
        },
        user: {
          id: dbClient.id,
          name: resolvedWalkInName || dbClient.name || clientName || "Cliente",
          phone: isUnregisteredWalkIn ? undefined : (dbClient.phone || clientPhone || undefined),
          email: isUnregisteredWalkIn ? undefined : (dbClient.email || formattedEmail || undefined),
        },
        status: appointmentStatus,
        paymentMethod: finalPaymentMethod,
        durationSpent: appointmentStatus === "COMPLETED" ? matchedService.duration : undefined,
      });

      // 9. Dispara e aguarda notificações por e-mail Resend antes de finalizar a função serverless na Vercel
      if (!isWalkIn) {
        const [year, month, day] = requestedBrazil.date.split("-");
        const dateFormatted = `${day}/${month}/${year}`;
        const timeFormatted = requestedBrazil.time;
        const emailTasks: Promise<unknown>[] = [];

        if (formattedEmail) {
          emailTasks.push(
            sendAppointmentConfirmationEmail({
              to: formattedEmail,
              clientName: dbClient.name || clientName || "Cliente VIP",
              serviceName: matchedService.name,
              servicePrice: matchedService.price,
              barberName: assignedBarber.name,
              dateFormatted,
              timeFormatted,
            }).catch((e) => console.error("Erro envio confirmação:", e))
          );
        }

        const barberRecipients = [assignedBarber.email];
        if (assignedBarber.id === "barbeiro-dono") {
          barberRecipients.push("jully_esp@hotmail.com");
        }

        for (const recipient of Array.from(new Set(barberRecipients.filter(Boolean)))) {
          emailTasks.push(
            sendNewBookingNotificationToBarber({
              to: recipient,
              barberName: assignedBarber.name,
              clientName: dbClient.name || clientName || "Cliente VIP",
              clientPhone: dbClient.phone || rawPhone || "Não informado",
              serviceName: matchedService.name,
              servicePrice: matchedService.price,
              dateFormatted,
              timeFormatted,
            }).catch((e) => console.error("Erro notificação barbeiro:", e))
          );
        }

        await Promise.allSettled(emailTasks);
      }

      return NextResponse.json({
        success: true,
        message: "Agendamento e conta de cliente criados com sucesso!",
        appointment: {
          ...dbAppointment,
          paymentMethod: finalPaymentMethod,
        },
        barber: assignedBarber,
        client: {
          id: dbClient.id,
          name: dbClient.name,
          email: dbClient.email,
          phone: dbClient.phone,
        },
      });
    } catch (dbErr: unknown) {
      console.error("ERRO NO BANCO AO AGENDAR (usando store local):", dbErr);

      const stored = addStoredAppointment({
        id: generatedAptId,
        date: appointmentDate.toISOString(),
        barberId: assignedBarber.id,
        service: {
          id: matchedService.id,
          name: matchedService.name,
          price: matchedService.price,
          duration: matchedService.duration,
        },
        user: {
          id: persistentClient.id,
          name: persistentClient.name,
          phone: persistentClient.phone || rawPhone || "(75) 98888-0000",
          email: formattedEmail || persistentClient.email,
        },
        status: appointmentStatus,
        paymentMethod: finalPaymentMethod,
        durationSpent: appointmentStatus === "COMPLETED" ? matchedService.duration : undefined,
      });

      if (!isWalkIn) {
        const [year, month, day] = requestedBrazil.date.split("-");
        const dateFormatted = `${day}/${month}/${year}`;
        const timeFormatted = requestedBrazil.time;
        const emailTasks: Promise<unknown>[] = [];

        if (formattedEmail) {
          emailTasks.push(
            sendAppointmentConfirmationEmail({
              to: formattedEmail,
              clientName: persistentClient.name,
              serviceName: matchedService.name,
              servicePrice: matchedService.price,
              barberName: assignedBarber.name,
              dateFormatted,
              timeFormatted,
            }).catch(() => {})
          );
        }

        const barberRecipients = [assignedBarber.email];
        if (assignedBarber.id === "barbeiro-dono") {
          barberRecipients.push("jully_esp@hotmail.com");
        }
        for (const recipient of Array.from(new Set(barberRecipients.filter(Boolean)))) {
          emailTasks.push(
            sendNewBookingNotificationToBarber({
              to: recipient,
              barberName: assignedBarber.name,
              clientName: persistentClient.name,
              clientPhone: persistentClient.phone || rawPhone || "Não informado",
              serviceName: matchedService.name,
              servicePrice: matchedService.price,
              dateFormatted,
              timeFormatted,
            }).catch(() => {})
          );
        }

        await Promise.allSettled(emailTasks);
      }

      return NextResponse.json({
        success: true,
        message: "Agendamento registrado com segurança",
        appointment: {
          ...stored,
          barber: assignedBarber,
        },
        barber: assignedBarber,
        client: {
          id: persistentClient.id,
          name: persistentClient.name,
          email: formattedEmail || persistentClient.email,
          phone: persistentClient.phone,
        },
      });
    }
  } catch (error: unknown) {
    console.error("ERRO GERAL:", error);
    const errMsg = error instanceof Error ? error.message : "Erro ao criar agendamento";
    return NextResponse.json(
      { error: errMsg },
      { status: 500 }
    );
  }
}
