import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { OFFICIAL_SERVICES } from "@/lib/services";
import { BARBERS } from "@/lib/barbers";

export async function GET() {
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS public."CashClosing" (
          "id" TEXT NOT NULL,
          "date" TIMESTAMP(3) NOT NULL,
          "totalRevenue" DOUBLE PRECISION NOT NULL,
          "totalExpenses" DOUBLE PRECISION,
          "closedBy" TEXT,
          "notes" TEXT,
          "barberRevenues" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

          CONSTRAINT "CashClosing_pkey" PRIMARY KEY ("id")
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS public."BarberSchedule" (
        "id" TEXT NOT NULL,
        "barberId" TEXT NOT NULL,
        "dateKey" TEXT NOT NULL,
        "isClosed" BOOLEAN NOT NULL DEFAULT false,
        "earlyClosingTime" TEXT,
        "lunchBreakTime" TEXT,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "BarberSchedule_pkey" PRIMARY KEY ("id")
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "BarberSchedule_barberId_dateKey_idx"
      ON public."BarberSchedule"("barberId", "dateKey");
    `);

    await prisma.$executeRawUnsafe(`
      ALTER TABLE public."Expense"
      ADD COLUMN IF NOT EXISTS "type" TEXT NOT NULL DEFAULT 'FIXO',
      ADD COLUMN IF NOT EXISTS "barberId" TEXT;
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "Expense_date_idx" ON public."Expense"("date");
    `);

    await prisma.$executeRawUnsafe(`
      CREATE INDEX IF NOT EXISTS "Expense_barberId_date_idx" ON public."Expense"("barberId", "date");
    `);

    await prisma.$executeRawUnsafe(`
      ALTER TABLE public."Appointment"
      ADD COLUMN IF NOT EXISTS "extraServices" TEXT;
    `);

    // Sincroniza todos os 9 serviços e combos oficiais
    for (const s of OFFICIAL_SERVICES) {
      try {
        await prisma.service.upsert({
          where: { id: s.id },
          update: {
            name: s.name,
            price: s.price,
            duration: s.duration,
            description: s.description,
          },
          create: {
            id: s.id,
            name: s.name,
            description: s.description,
            price: s.price,
            duration: s.duration,
          },
        });
      } catch (err) {
        console.warn(`Erro ao sincronizar serviço ${s.id}:`, err);
      }
    }

    // Sincroniza todos os 3 barbeiros oficiais
    for (const b of BARBERS) {
      try {
        await prisma.barber.upsert({
          where: { id: b.id },
          update: {
            name: b.name,
            commissionRate: b.commissionRate,
          },
          create: {
            id: b.id,
            name: b.name,
            commissionRate: b.commissionRate,
          },
        });
      } catch (err) {
        console.warn(`Erro ao sincronizar barbeiro ${b.id}:`, err);
      }
    }

    const servicesCount = await prisma.service.count();
    const barbersCount = await prisma.barber.count();
    const closingsCount = await prisma.cashClosing.count();

    return NextResponse.json({
      success: true,
      message: "Banco de dados sincronizado e atualizado!",
      servicesCount,
      barbersCount,
      closingsCount,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
