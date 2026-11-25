import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import prisma from "@/lib/prisma";
import { authOptions } from "@/lib/auth";
import { BARBERS, getBarberById } from "@/lib/barbers";
import { normalizeBarberId } from "@/lib/barber-availability";
import { getCalendarMonthInfo } from "@/lib/financial-month";
import { getBrazilDateAndTimeString, getBrazilNow, parseBrazilDateTime } from "@/lib/timezone";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;
    const sessionBarberId = (session?.user as any)?.barberId as string | undefined;

    if (!session || (userRole !== "ADMIN" && userRole !== "BARBER")) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const monthParam = searchParams.get("month");
    const dateParam = searchParams.get("date");
    const typeFilter = searchParams.get("type");
    const barberParam = searchParams.get("barberId");

    const monthInfo = getCalendarMonthInfo(monthParam, dateParam);
    const ownBarberId = sessionBarberId ? normalizeBarberId(sessionBarberId) : undefined;

    const rawExpenses = await prisma.expense.findMany({
      where: {
        date: { gte: monthInfo.queryStart, lte: monthInfo.queryEnd },
        ...(userRole === "BARBER" && ownBarberId
          ? { type: "VALE", barberId: ownBarberId }
          : {}),
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    });

    const filtered = rawExpenses
      .map((exp) => {
        const { date: dateKey } = getBrazilDateAndTimeString(exp.date);
        const normalizedBarber = exp.barberId ? normalizeBarberId(exp.barberId) : null;
        return {
          id: exp.id,
          description: exp.description,
          amount: Number(exp.amount || 0),
          type: exp.type || "FIXO",
          barberId: normalizedBarber,
          barberName: normalizedBarber ? getBarberById(normalizedBarber)?.name || normalizedBarber : null,
          date: exp.date,
          dateKey,
          createdAt: exp.createdAt,
        };
      })
      .filter((exp) => {
        if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
          if (exp.dateKey !== dateParam) return false;
        } else if (!exp.dateKey.startsWith(monthInfo.monthKey)) {
          return false;
        }

        if (userRole === "BARBER") {
          return exp.type === "VALE" && exp.barberId === ownBarberId;
        }

        if (typeFilter && exp.type !== typeFilter) return false;
        if (barberParam && barberParam !== "all") {
          return exp.barberId === normalizeBarberId(barberParam);
        }
        return true;
      });

    return NextResponse.json(filtered, {
      headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
    });
  } catch (error) {
    console.error("Erro ao buscar despesas:", error);
    return NextResponse.json({ error: "Erro ao buscar despesas." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;
    const sessionBarberId = (session?.user as any)?.barberId as string | undefined;

    if (!session || (userRole !== "ADMIN" && userRole !== "BARBER")) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const body = await req.json();
    const cleanDescription = String(body.description || "").trim();
    const numericAmount = Number(body.amount);
    const requestedDate = typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
      ? body.date.trim()
      : getBrazilNow().date;

    if (!cleanDescription) {
      return NextResponse.json({ error: "Informe a descrição da despesa." }, { status: 400 });
    }

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return NextResponse.json({ error: "Informe um valor maior que zero." }, { status: 400 });
    }

    const ownBarberId = sessionBarberId ? normalizeBarberId(sessionBarberId) : undefined;
    let finalType: "FIXO" | "VALE" = body.type === "VALE" ? "VALE" : "FIXO";
    let finalBarberId: string | null = null;

    if (userRole === "BARBER") {
      // Barbeiro só lança despesa/vale individual vinculado ao seu próprio caixa
      if (!ownBarberId) {
        return NextResponse.json({ error: "Perfil do barbeiro não identificado." }, { status: 403 });
      }
      finalType = "VALE";
      finalBarberId = ownBarberId;
    } else if (finalType === "VALE") {
      const candidate = normalizeBarberId(body.barberId || ownBarberId || BARBERS[0].id);
      const validBarber = BARBERS.find((b) => b.id === candidate);
      if (!validBarber) {
        return NextResponse.json({ error: "Barbeiro inválido." }, { status: 400 });
      }
      finalBarberId = validBarber.id;
    }

    // Armazena ao meio-dia (-03:00) para impedir virada de dia/mês em servidores UTC
    const persistedDate = parseBrazilDateTime(requestedDate, "12:00");

    const expense = await prisma.expense.create({
      data: {
        description: cleanDescription,
        amount: Math.round(numericAmount * 100) / 100,
        type: finalType,
        barberId: finalBarberId,
        date: persistedDate,
      },
    });

    return NextResponse.json({
      success: true,
      expense: {
        ...expense,
        dateKey: getBrazilDateAndTimeString(expense.date).date,
        barberName: finalBarberId ? getBarberById(finalBarberId)?.name || finalBarberId : null,
      },
    });
  } catch (error) {
    console.error("Erro ao criar despesa:", error);
    return NextResponse.json({ error: "Erro ao registrar despesa." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;
    const sessionBarberId = (session?.user as any)?.barberId as string | undefined;

    if (!session || (userRole !== "ADMIN" && userRole !== "BARBER")) {
      return NextResponse.json({ error: "Acesso não autorizado." }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "ID da despesa não informado." }, { status: 400 });
    }

    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Despesa não encontrada." }, { status: 404 });
    }

    if (userRole === "BARBER") {
      const ownBarberId = sessionBarberId ? normalizeBarberId(sessionBarberId) : undefined;
      if (
        !ownBarberId ||
        existing.type !== "VALE" ||
        !existing.barberId ||
        normalizeBarberId(existing.barberId) !== ownBarberId
      ) {
        return NextResponse.json({ error: "Você só pode excluir suas próprias despesas." }, { status: 403 });
      }
    }

    await prisma.expense.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao excluir despesa:", error);
    return NextResponse.json({ error: "Erro ao excluir despesa." }, { status: 500 });
  }
}
