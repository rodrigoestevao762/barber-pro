"use client";

import React, { useId, useMemo, useState } from "react";
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Calendar,
  Scissors,
  Wallet,
  Plus,
  Trash2,
  X,
  Receipt,
  Award,
  ChevronRight,
  BarChart3,
} from "lucide-react";
import { BARBERS } from "@/lib/barbers";
import { getBrazilNow } from "@/lib/timezone";

export interface DailySeriesRow {
  date: string;
  day: number;
  dayLabel: string;
  weekday: string;
  cutsCount: number;
  grossRevenue: number;
  commission: number;
  houseShare: number;
  shopExpenses: number;
  personalExpenses: number;
  expenses: number;
  netProfit: number;
  cumulativeGross: number;
  cumulativeCommission: number;
  cumulativeHouseShare: number;
  cumulativeExpenses: number;
  cumulativeNetProfit: number;
}

export interface MonthlyBarberItem {
  id: string;
  name: string;
  role: string;
  avatar: string;
  commissionRate: number;
  totalApts: number;
  completedApts: number;
  grossRevenue: number;
  commission: number;
  houseShare: number;
  personalExpenses: number;
  netProfit: number;
}

export interface MonthlyExpenseItem {
  id: string;
  description: string;
  amount: number;
  type: "FIXO" | "VALE" | string;
  barberId?: string | null;
  barberName?: string | null;
  date: string;
  dateKey: string;
}

export interface MonthlySummaryData {
  month: string;
  monthLabel: string;
  daysInMonth: number;
  scope: "SHOP" | "BARBER";
  barberId: string | null;
  barberName: string | null;
  completedCuts: number;
  totalGross: number;
  totalCommissions: number;
  totalHouseShare: number;
  totalShopExpenses: number;
  totalBarberExpenses: number;
  netShopProfit: number | null;
  netIndividualProfit: number | null;
  expenses: MonthlyExpenseItem[];
  dailySeries: DailySeriesRow[];
  barberBreakdown: MonthlyBarberItem[];
}

interface MonthlyFinancialSectionProps {
  monthlySummary: MonthlySummaryData | null | undefined;
  selectedMonth: string;
  selectedDate: string;
  isAdmin: boolean;
  onChangeMonth: (newMonth: string) => void;
  onSelectDate?: (dateStr: string) => void;
  onSelectBarber?: (barberId: string) => void;
  onExpenseMutated: () => Promise<void> | void;
}

const formatBRL = (val: number) =>
  `R$ ${Number(val || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function MonthlyFinancialSection({
  monthlySummary,
  selectedMonth,
  selectedDate,
  isAdmin,
  onChangeMonth,
  onSelectDate,
  onSelectBarber,
  onExpenseMutated,
}: MonthlyFinancialSectionProps) {
  const monthInputId = useId();
  const expenseDescId = useId();
  const expenseAmountId = useId();
  const expenseDateId = useId();

  const [showOnlyActiveDays, setShowOnlyActiveDays] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [modalExpenseType, setModalExpenseType] = useState<"FIXO" | "VALE">("FIXO");
  const [modalBarberId, setModalBarberId] = useState<string>("barbeiro-dono");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(selectedDate || getBrazilNow().date);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState("");

  const todayStr = getBrazilNow().date;

  const displayedDays = useMemo(() => {
    const series = monthlySummary?.dailySeries || [];
    if (!showOnlyActiveDays) return series;
    return series.filter(
      (d) =>
        d.cutsCount > 0 ||
        d.grossRevenue > 0 ||
        d.expenses > 0 ||
        d.date === selectedDate ||
        d.date === todayStr
    );
  }, [monthlySummary?.dailySeries, showOnlyActiveDays, selectedDate, todayStr]);

  if (!monthlySummary) return null;

  const isIndividual = monthlySummary.scope === "BARBER";
  const netProfitValue = isIndividual
    ? Number(monthlySummary.netIndividualProfit ?? 0)
    : Number(monthlySummary.netShopProfit ?? 0);
  const totalExpenseValue = isIndividual
    ? Number(monthlySummary.totalBarberExpenses || 0)
    : Number(monthlySummary.totalShopExpenses || 0);

  const openModalForScope = (forceType?: "FIXO" | "VALE") => {
    const targetType: "FIXO" | "VALE" =
      !isAdmin || isIndividual ? "VALE" : forceType || "FIXO";
    setModalExpenseType(targetType);
    setModalBarberId(monthlySummary.barberId || BARBERS[0].id);
    setExpenseDate(
      selectedDate.startsWith(selectedMonth)
        ? selectedDate
        : `${selectedMonth}-01`
    );
    setDescription("");
    setAmount("");
    setFormError("");
    setIsAddModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");

    const parsedAmount = Number(String(amount).replace(",", "."));
    if (!description.trim()) {
      setFormError("Informe uma descrição.");
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError("Informe um valor válido maior que zero.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: description.trim(),
          amount: parsedAmount,
          type: !isAdmin || isIndividual ? "VALE" : modalExpenseType,
          barberId:
            !isAdmin || isIndividual
              ? monthlySummary.barberId
              : modalExpenseType === "VALE"
              ? modalBarberId
              : null,
          date: expenseDate,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Não foi possível salvar a despesa.");
        return;
      }

      setIsAddModalOpen(false);
      await onExpenseMutated();
    } catch {
      setFormError("Erro de conexão ao registrar despesa.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    if (!window.confirm("Deseja realmente excluir este lançamento de despesa?")) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/expenses?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await onExpenseMutated();
      }
    } finally {
      setDeletingId(null);
    }
  };

  const monthlyExpensesList = monthlySummary.expenses || [];
  const maxDayGross = Math.max(
    1,
    ...(monthlySummary.dailySeries || []).map((d) => d.grossRevenue)
  );

  return (
    <section
      aria-label="Controle Mensal e Faturamento Dia a Dia"
      className="bg-[#060E1B]/90 border border-blue-900/45 rounded-3xl p-5 sm:p-7 space-y-7 shadow-2xl"
    >
      {/* Cabeçalho Mensal + Seletor de Mês */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-widest bg-blue-600/20 text-blue-300 border border-blue-500/35">
              <BarChart3 className="w-3.5 h-3.5" />
              {isIndividual
                ? `Fechamento Mensal Individual · ${monthlySummary.barberName || "Barbeiro"}`
                : "Fechamento Mensal Geral · Casa & Equipe"}
            </span>
            <span className="text-[11px] text-gray-400 font-medium">
              {monthlySummary.completedCuts} atendimento(s) concluído(s) em{" "}
              <strong className="text-white">{monthlySummary.monthLabel}</strong>
            </span>
          </div>
          <h3 className="text-2xl sm:text-3xl font-serif text-white">
            Produção, Despesas &amp;{" "}
            <span className="text-blue-400 italic">Lucro Mensal</span>
          </h3>
          <p className="text-xs text-gray-400 mt-1">
            {isIndividual
              ? "Acompanhe sua produção bruta (100%), sua comissão de 45%, suas despesas/vales e seu lucro líquido dia a dia até fechar o mês."
              : "Controle completo de entradas brutas do mês, repasses de 45%, fatia da casa (55%), despesas mensais e lucro líquido acumulado dia a dia."}
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3 shrink-0">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={monthInputId}
              className="text-[10px] font-bold uppercase tracking-widest text-gray-400"
            >
              Mês de Referência
            </label>
            <input
              id={monthInputId}
              name="month"
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                if (e.target.value) onChangeMonth(e.target.value);
              }}
              className="bg-[#050B14] border border-white/15 rounded-xl px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-blue-500 min-h-[40px] [&::-webkit-calendar-picker-indicator]:invert"
            />
          </div>

          <button
            type="button"
            onClick={() => openModalForScope(isIndividual ? "VALE" : "FIXO")}
            className="px-4 py-2.5 min-h-[40px] rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-300 font-bold uppercase tracking-wider text-[11px] flex items-center gap-2 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>
              {isIndividual ? "Lançar Despesa / Vale" : "Lançar Despesa Mensal"}
            </span>
          </button>
        </div>
      </div>

      {/* 4 Cards Principais do Mês */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Produção Bruta do Mês */}
        <div className="bg-white/[0.04] border border-white/10 rounded-2xl p-5 flex flex-col justify-between min-w-0">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400">
                Produção Bruta do Mês
              </p>
              <p className="text-2xl sm:text-3xl font-serif text-white mt-1 truncate">
                {formatBRL(monthlySummary.totalGross)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-white shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <p className="text-[11px] text-gray-400">
            100% dos {monthlySummary.completedCuts} serviço(s) concluídos em {monthlySummary.monthLabel}.
          </p>
        </div>

        {/* 2. Produção Líquida / Comissão 45% (Individual) OU Fatia Casa 55% + Equipe 45% (Shop) */}
        {isIndividual ? (
          <div className="bg-blue-600/10 border border-blue-500/35 rounded-2xl p-5 flex flex-col justify-between min-w-0">
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-widest text-blue-300">
                  Comissão do Mês (45%)
                </p>
                <p className="text-2xl sm:text-3xl font-serif text-blue-400 mt-1 truncate">
                  {formatBRL(monthlySummary.totalCommissions)}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
                <Award className="w-5 h-5" />
              </div>
            </div>
            <p className="text-[11px] text-gray-300">
              Repasse da Casa (55%):{" "}
              <strong className="text-white font-mono">
                {formatBRL(monthlySummary.totalHouseShare)}
              </strong>
            </p>
          </div>
        ) : (
          <div className="bg-blue-600/10 border border-blue-500/35 rounded-2xl p-5 flex flex-col justify-between min-w-0">
            <div className="flex items-start justify-between gap-2 mb-3">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-widest text-blue-300">
                  Fatia da Casa (55%)
                </p>
                <p className="text-2xl sm:text-3xl font-serif text-blue-400 mt-1 truncate">
                  {formatBRL(monthlySummary.totalHouseShare)}
                </p>
              </div>
              <div className="w-10 h-10 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400 shrink-0">
                <Scissors className="w-5 h-5" />
              </div>
            </div>
            <p className="text-[11px] text-gray-300">
              Comissões Equipe (45%):{" "}
              <strong className="text-white font-mono">
                {formatBRL(monthlySummary.totalCommissions)}
              </strong>
            </p>
          </div>
        )}

        {/* 3. Despesas Mensais */}
        <div className="bg-red-500/[0.08] border border-red-500/30 rounded-2xl p-5 flex flex-col justify-between min-w-0">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-red-300">
                {isIndividual ? "Despesas / Vales no Mês" : "Despesas da Barbearia (Mês)"}
              </p>
              <p className="text-2xl sm:text-3xl font-serif text-red-400 mt-1 truncate">
                - {formatBRL(totalExpenseValue)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/35 flex items-center justify-center text-red-400 shrink-0">
              <TrendingDown className="w-5 h-5" />
            </div>
          </div>
          <p className="text-[11px] text-gray-300">
            {isIndividual
              ? "Vales e gastos individuais abatidos da sua comissão."
              : `Custos mensais fixos (${monthlySummary.expenses.filter((e) => e.type === "FIXO").length} lançamentos).`}
          </p>
        </div>

        {/* 4. Lucro / Produção Líquida do Mês */}
        <div
          className={`rounded-2xl p-5 flex flex-col justify-between border min-w-0 ${
            netProfitValue >= 0
              ? "bg-emerald-500/[0.10] border-emerald-500/40"
              : "bg-red-500/[0.12] border-red-500/45"
          }`}
        >
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="min-w-0">
              <p
                className={`text-[10px] font-bold uppercase tracking-widest ${
                  netProfitValue >= 0 ? "text-emerald-300" : "text-red-300"
                }`}
              >
                {isIndividual ? "Lucro Líquido do Mês" : "Lucro Líquido da Casa (Mês)"}
              </p>
              <p
                className={`text-2xl sm:text-3xl font-serif mt-1 truncate ${
                  netProfitValue >= 0 ? "text-emerald-400" : "text-red-400"
                }`}
              >
                {formatBRL(netProfitValue)}
              </p>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center border shrink-0 ${
                netProfitValue >= 0
                  ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-400"
                  : "bg-red-500/20 border-red-500/40 text-red-400"
              }`}
            >
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <p className="text-[11px] text-gray-200">
            {isIndividual
              ? "Produção líquida final (45% comissão − despesas/vales)."
              : "Saldo líquido real (55% casa − despesas do mês)."}
          </p>
        </div>
      </div>

      {/* Resumo Mensal Individualizado dos 3 Barbeiros (somente na visão geral do Dono) */}
      {isAdmin && !isIndividual && monthlySummary.barberBreakdown?.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h4 className="text-lg font-serif text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-blue-400" />
              Produção &amp; Lucro Mensal por Barbeiro ({monthlySummary.monthLabel})
            </h4>
            <span className="text-[11px] text-gray-400">
              Toque em um profissional para ver o extrato mensal dele dia a dia
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {monthlySummary.barberBreakdown.map((b) => {
              const isOwner = b.role === "ADMIN";
              return (
                <div
                  key={`month-barber-${b.id}`}
                  className="bg-[#050B14] border border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-3 hover:border-blue-500/45 transition-all"
                >
                  <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={b.avatar}
                        alt={b.name}
                        width={36}
                        height={36}
                        className="w-9 h-9 rounded-full object-cover object-top border border-white/20 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{b.name}</p>
                        <p className="text-[10px] text-gray-400">
                          {b.completedApts} corte(s) no mês · {isOwner ? "Dono (45%)" : "Comissão 45%"}
                        </p>
                      </div>
                    </div>
                    {onSelectBarber && (
                      <button
                        type="button"
                        onClick={() => onSelectBarber(b.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-600/15 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-[10px] font-bold uppercase tracking-wider shrink-0 transition-colors cursor-pointer"
                      >
                        Extrato
                      </button>
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-gray-400">Produção Bruta (Mês):</span>
                      <span className="text-white font-mono font-semibold">
                        {formatBRL(b.grossRevenue)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-blue-400">Comissão Bruta (45%):</span>
                      <span className="text-blue-400 font-mono font-semibold">
                        {formatBRL(b.commission)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-red-400">Vales / Despesas (Mês):</span>
                      <span className="text-red-400 font-mono">
                        - {formatBRL(b.personalExpenses)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-400">Repasse Casa (55%):</span>
                      <span className="text-gray-300 font-mono">
                        {formatBRL(b.houseShare)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-white/10 font-bold">
                      <span className="text-emerald-300">Líquido do Barbeiro (Mês):</span>
                      <span
                        className={`font-mono ${
                          b.netProfit >= 0 ? "text-emerald-400" : "text-red-400"
                        }`}
                      >
                        {formatBRL(b.netProfit)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Extrato Dia a Dia até Totalizar o Mês */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-lg font-serif text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-400" />
              Faturamento Dia a Dia — {monthlySummary.monthLabel}
            </h4>
            <p className="text-xs text-gray-400">
              Acompanhamento de cada dia até somar o total do mês. Toque em um dia para abrir os atendimentos daquela data.
            </p>
          </div>

          <div className="flex items-center gap-1.5 bg-[#050B14] border border-white/10 p-1 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setShowOnlyActiveDays(false)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                !showOnlyActiveDays
                  ? "bg-blue-600 text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Todos os dias (01–{String(monthlySummary.daysInMonth).padStart(2, "0")})
            </button>
            <button
              type="button"
              onClick={() => setShowOnlyActiveDays(true)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                showOnlyActiveDays
                  ? "bg-blue-600 text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              Com movimento
            </button>
          </div>
        </div>

        {/* Versão Desktop: Tabela semântica */}
        <div className="hidden md:block rounded-2xl border border-white/10 bg-[#050B14] overflow-hidden">
          <div className="max-h-[420px] overflow-y-auto overscroll-contain">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#081326] text-[10px] uppercase tracking-wider text-gray-300 border-b border-white/10 z-10">
                <tr>
                  <th scope="col" className="py-3 px-4">Dia</th>
                  <th scope="col" className="py-3 px-3 text-center">Cortes</th>
                  <th scope="col" className="py-3 px-3 text-right">Bruto Dia (100%)</th>
                  <th scope="col" className="py-3 px-3 text-right">
                    {isIndividual ? "Comissão Dia (45%)" : "Casa Dia (55%)"}
                  </th>
                  <th scope="col" className="py-3 px-3 text-right">
                    {isIndividual ? "Vales Dia" : "Despesas Dia"}
                  </th>
                  <th scope="col" className="py-3 px-3 text-right">Líquido Dia</th>
                  <th scope="col" className="py-3 px-4 text-right text-blue-300">
                    Acumulado Bruto → Líquido
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {displayedDays.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-gray-500 italic">
                      Nenhum lançamento registrado neste filtro mensal.
                    </td>
                  </tr>
                ) : (
                  displayedDays.map((d) => {
                    const isSelected = d.date === selectedDate;
                    const isToday = d.date === todayStr;
                    const hasActivity = d.cutsCount > 0 || d.grossRevenue > 0 || d.expenses > 0;
                    const barPct = Math.round((d.grossRevenue / maxDayGross) * 100);

                    return (
                      <tr
                        key={d.date}
                        onClick={() => onSelectDate?.(d.date)}
                        className={`transition-colors ${
                          onSelectDate ? "cursor-pointer hover:bg-blue-600/10" : ""
                        } ${
                          isSelected
                            ? "bg-blue-600/15"
                            : hasActivity
                            ? "bg-white/[0.015]"
                            : "opacity-60"
                        }`}
                      >
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-white">
                              {d.dayLabel}
                            </span>
                            <span className="text-[10px] text-gray-400 uppercase">
                              {d.weekday}
                            </span>
                            {isToday && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold uppercase">
                                Hoje
                              </span>
                            )}
                            {isSelected && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-600 text-white font-bold uppercase">
                                Selecionado
                              </span>
                            )}
                          </div>
                          {d.grossRevenue > 0 && (
                            <div className="mt-1 h-1 w-24 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full bg-blue-500 rounded-full"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-gray-200">
                          {d.cutsCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-white">
                          {formatBRL(d.grossRevenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-blue-300">
                          {formatBRL(isIndividual ? d.commission : d.houseShare)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-red-400">
                          {d.expenses > 0 ? `- ${formatBRL(d.expenses)}` : "—"}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-bold ${
                            d.netProfit > 0
                              ? "text-emerald-400"
                              : d.netProfit < 0
                              ? "text-red-400"
                              : "text-gray-500"
                          }`}
                        >
                          {formatBRL(d.netProfit)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono">
                          <span className="text-gray-200">{formatBRL(d.cumulativeGross)}</span>
                          <span className="text-gray-500 mx-1">→</span>
                          <span
                            className={`font-bold ${
                              d.cumulativeNetProfit >= 0 ? "text-emerald-400" : "text-red-400"
                            }`}
                          >
                            {formatBRL(d.cumulativeNetProfit)}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot className="bg-[#081326] border-t-2 border-blue-500/40 font-bold text-xs">
                <tr>
                  <td className="py-3.5 px-4 uppercase tracking-wider text-blue-300">
                    TOTAL DO MÊS ({monthlySummary.monthLabel})
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-white">
                    {monthlySummary.completedCuts}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono text-white">
                    {formatBRL(monthlySummary.totalGross)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono text-blue-300">
                    {formatBRL(
                      isIndividual ? monthlySummary.totalCommissions : monthlySummary.totalHouseShare
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-mono text-red-400">
                    - {formatBRL(totalExpenseValue)}
                  </td>
                  <td
                    className={`py-3.5 px-3 text-right font-mono ${
                      netProfitValue >= 0 ? "text-emerald-400" : "text-red-400"
                    }`}
                  >
                    {formatBRL(netProfitValue)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono text-emerald-400">
                    {formatBRL(monthlySummary.totalGross)} → {formatBRL(netProfitValue)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Versão Mobile: Lista compacta dia a dia até totalizar o mês */}
        <div className="md:hidden space-y-2.5">
          <div className="max-h-[380px] overflow-y-auto overscroll-contain space-y-2 pr-1">
            {displayedDays.length === 0 ? (
              <p className="text-center py-6 text-xs text-gray-500 italic bg-[#050B14] rounded-2xl border border-white/10">
                Nenhum movimento registrado com este filtro.
              </p>
            ) : (
              displayedDays.map((d) => {
                const isSelected = d.date === selectedDate;
                const isToday = d.date === todayStr;
                const hasActivity = d.cutsCount > 0 || d.grossRevenue > 0 || d.expenses > 0;

                return (
                  <button
                    key={`mob-${d.date}`}
                    type="button"
                    onClick={() => onSelectDate?.(d.date)}
                    className={`w-full text-left rounded-2xl p-3.5 border transition-colors ${
                      isSelected
                        ? "bg-blue-600/15 border-blue-500"
                        : hasActivity
                        ? "bg-[#050B14] border-white/15"
                        : "bg-[#050B14]/60 border-white/5 opacity-65"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono font-bold text-sm text-white">
                          {d.dayLabel}
                        </span>
                        <span className="text-[10px] text-gray-400 uppercase">
                          {d.weekday}
                        </span>
                        {isToday && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold uppercase">
                            Hoje
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-gray-300 shrink-0">
                        {d.cutsCount} corte(s)
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px] pt-1.5 border-t border-white/5">
                      <div>
                        <span className="block text-[9px] text-gray-400 uppercase">Bruto Dia</span>
                        <span className="font-mono font-semibold text-white">
                          {formatBRL(d.grossRevenue)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[9px] text-gray-400 uppercase">
                          {isIndividual ? "Líquido Dia" : "Lucro Dia"}
                        </span>
                        <span
                          className={`font-mono font-bold ${
                            d.netProfit > 0
                              ? "text-emerald-400"
                              : d.netProfit < 0
                              ? "text-red-400"
                              : "text-gray-400"
                          }`}
                        >
                          {formatBRL(d.netProfit)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-[9px] text-blue-300 uppercase">Acum. Mês</span>
                        <span className="font-mono font-bold text-blue-400">
                          {formatBRL(d.cumulativeGross)}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Barra fixa de Total do Mês no Mobile */}
          <div className="rounded-2xl bg-[#081326] border border-blue-500/40 p-4 space-y-2 text-xs">
            <div className="flex justify-between items-center font-bold text-blue-300 uppercase tracking-wider text-[11px]">
              <span>TOTAL DO MÊS ({monthlySummary.monthLabel})</span>
              <span>{monthlySummary.completedCuts} cortes</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-white/10">
              <div>
                <span className="block text-[9px] text-gray-400 uppercase">Bruto Mês</span>
                <span className="font-mono font-bold text-white">
                  {formatBRL(monthlySummary.totalGross)}
                </span>
              </div>
              <div>
                <span className="block text-[9px] text-red-300 uppercase">Despesas</span>
                <span className="font-mono font-bold text-red-400">
                  - {formatBRL(totalExpenseValue)}
                </span>
              </div>
              <div className="text-right">
                <span className="block text-[9px] text-emerald-300 uppercase">Lucro Líq.</span>
                <span
                  className={`font-mono font-bold ${
                    netProfitValue >= 0 ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {formatBRL(netProfitValue)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Lista de Despesas / Vales do Mês (Banco PostgreSQL) */}
      <div className="bg-[#050B14] border border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-red-400" />
            <h4 className="text-base font-serif text-white">
              {isIndividual
                ? `Minhas Despesas e Vales em ${monthlySummary.monthLabel}`
                : `Lançamentos de Despesas & Vales em ${monthlySummary.monthLabel}`}
            </h4>
          </div>
          <button
            type="button"
            onClick={() => openModalForScope(isIndividual ? "VALE" : "FIXO")}
            className="text-xs font-bold text-blue-400 hover:text-blue-300 inline-flex items-center gap-1 self-start sm:self-auto cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Novo lançamento
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {monthlyExpensesList.length === 0 ? (
          <p className="text-xs text-gray-500 italic py-4 text-center">
            Nenhuma despesa registrada no banco para {monthlySummary.monthLabel}.
          </p>
        ) : (
          <ul className="space-y-2 max-h-72 overflow-y-auto overscroll-contain pr-1">
            {monthlyExpensesList.map((exp) => (
              <li
                key={exp.id}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-medium text-white truncate">
                      {exp.description}
                    </span>
                    <span
                      className={`text-[9px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full ${
                        exp.type === "VALE"
                          ? "bg-orange-500/20 text-orange-300"
                          : "bg-red-500/20 text-red-300"
                      }`}
                    >
                      {exp.type === "VALE"
                        ? exp.barberName
                          ? `Vale · ${exp.barberName.split(" ")[0]}`
                          : "Despesa / Vale Individual"
                        : "Despesa Fixa da Casa"}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-400 font-mono mt-0.5">
                    {exp.dateKey.split("-").reverse().join("/")}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono font-bold text-sm text-red-400">
                    - {formatBRL(exp.amount)}
                  </span>
                  <button
                    type="button"
                    disabled={deletingId === exp.id}
                    onClick={() => handleDeleteExpense(exp.id)}
                    aria-label={`Excluir despesa ${exp.description}`}
                    className="p-2 rounded-lg bg-white/5 hover:bg-red-500/20 text-gray-400 hover:text-red-300 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Modal Acessível para Lançar Despesa / Vale no Banco */}
      {isAddModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-monthly-expense-title"
          className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
        >
          <div className="bg-[#050B14] border border-blue-500/40 rounded-3xl w-full max-w-md p-6 sm:p-7 shadow-2xl relative">
            <button
              type="button"
              onClick={() => setIsAddModalOpen(false)}
              aria-label="Fechar modal de despesa"
              className="absolute top-5 right-5 text-gray-400 hover:text-white p-1.5 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <h3 id="modal-monthly-expense-title" className="text-xl font-serif text-white">
              {!isAdmin || isIndividual
                ? "Lançar Despesa / Vale"
                : "Lançar Despesa do Mês"}
            </h3>
            <p className="text-xs text-gray-400 mt-1 mb-5">
              O valor será salvo no banco de dados e atualizado no cálculo do lucro líquido mensal.
            </p>

            <form onSubmit={handleSaveExpense} className="space-y-4">
              {isAdmin && !isIndividual && (
                <fieldset className="space-y-2">
                  <legend className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                    Tipo de Despesa
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    <label
                      className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        modalExpenseType === "FIXO"
                          ? "bg-red-500/15 border-red-500/50 text-white"
                          : "bg-white/[0.02] border-white/10 text-gray-400"
                      }`}
                    >
                      <input
                        type="radio"
                        name="expenseType"
                        value="FIXO"
                        checked={modalExpenseType === "FIXO"}
                        onChange={() => setModalExpenseType("FIXO")}
                      />
                      <span>Fixa da Barbearia</span>
                    </label>
                    <label
                      className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        modalExpenseType === "VALE"
                          ? "bg-orange-500/15 border-orange-500/50 text-white"
                          : "bg-white/[0.02] border-white/10 text-gray-400"
                      }`}
                    >
                      <input
                        type="radio"
                        name="expenseType"
                        value="VALE"
                        checked={modalExpenseType === "VALE"}
                        onChange={() => setModalExpenseType("VALE")}
                      />
                      <span>Vale / Barbeiro</span>
                    </label>
                  </div>
                </fieldset>
              )}

              {isAdmin && !isIndividual && modalExpenseType === "VALE" && (
                <div>
                  <label
                    htmlFor="modal-barber-select"
                    className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1"
                  >
                    Profissional
                  </label>
                  <select
                    id="modal-barber-select"
                    name="barberId"
                    value={modalBarberId}
                    onChange={(e) => setModalBarberId(e.target.value)}
                    className="w-full bg-[#081221] border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 min-h-[44px]"
                  >
                    {BARBERS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor={expenseDescId}
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1"
                >
                  Descrição *
                </label>
                <input
                  id={expenseDescId}
                  name="description"
                  type="text"
                  required
                  placeholder={
                    !isAdmin || isIndividual || modalExpenseType === "VALE"
                      ? "Ex: Adiantamento, Lanche, Material pessoal"
                      : "Ex: Energia, Água, Aluguel, Produtos"
                  }
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2.5 text-base text-white focus:outline-none focus:border-blue-500 min-h-[48px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={expenseAmountId}
                    className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1"
                  >
                    Valor (R$) *
                  </label>
                  <input
                    id={expenseAmountId}
                    name="amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    inputMode="decimal"
                    required
                    placeholder="0.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2.5 text-base text-white focus:outline-none focus:border-blue-500 min-h-[48px]"
                  />
                </div>
                <div>
                  <label
                    htmlFor={expenseDateId}
                    className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1"
                  >
                    Data *
                  </label>
                  <input
                    id={expenseDateId}
                    name="date"
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full bg-white/5 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 min-h-[48px] [&::-webkit-calendar-picker-indicator]:invert"
                  />
                </div>
              </div>

              {formError && (
                <p role="alert" className="text-xs text-red-400 font-medium">
                  {formError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-white text-white hover:text-[#050B14] font-bold uppercase tracking-widest text-xs transition-all disabled:opacity-50 cursor-pointer min-h-[48px]"
              >
                {submitting ? "Salvando no Banco..." : "Salvar Lançamento"}
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
