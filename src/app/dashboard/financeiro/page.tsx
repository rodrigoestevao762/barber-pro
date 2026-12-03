"use client";

import { motion, AnimatePresence } from "framer-motion";
import { createPortal } from "react-dom";
import { useState, useEffect, useSyncExternalStore } from "react";
import { TrendingUp, TrendingDown, DollarSign, Plus, X, Wallet, ArrowUpRight, Scissors, Receipt, User, Award, Shield, Lock, CheckCircle, Sparkles, CreditCard, Banknote, Trash2 } from "lucide-react";
import { BARBERS, BarberData } from "@/lib/barbers";
import { OFFICIAL_SERVICES, ServiceItem } from "@/lib/services";
import { useSession } from "next-auth/react";
import { getBrazilNow } from "@/lib/timezone";
import MonthlyFinancialSection, { MonthlySummaryData } from "@/components/MonthlyFinancialSection";
import WalkInSlotPicker from "@/components/WalkInSlotPicker";

interface FinanceExpense {
  id: string;
  description: string;
  amount: number;
  type: "FIXO" | "VALE" | string;
  barberId?: string | null;
  barberName?: string | null;
  dateKey?: string;
}

interface FinanceBarberItem {
  id: string;
  name: string;
  role: string;
  avatar?: string;
  cutsToday: number;
  totalEarned: number;
  personalExpenses: number;
  isClosed: boolean;
  commissionRate: number;
}

export default function FinanceiroPage() {
  const { data: session } = useSession();
  const userRole = session?.user?.role || "ADMIN";
  const userBarberId = session?.user?.barberId ?? undefined;
  const isAdmin = userRole === "ADMIN";

  const [loading, setLoading] = useState(true);
  
  // Modais
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isValeModalOpen, setIsValeModalOpen] = useState(false);
  const [valeDesc, setValeDesc] = useState("");
  const [valeAmount, setValeAmount] = useState("");

  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const [isWalkInModalOpen, setIsWalkInModalOpen] = useState(false);
  const [selectedBarber, setSelectedBarber] = useState<FinanceBarberItem | null>(null);
  const [selectedServiceId, setSelectedServiceId] = useState<string>("corte");
  const [walkInTime, setWalkInTime] = useState<string>("");
  const [walkInMode, setWalkInMode] = useState<"slot" | "cash">("slot");
  const [walkInClientName, setWalkInClientName] = useState<string>("Cliente Balcão");
  const [walkInError, setWalkInError] = useState<string>("");
  const [walkInRefreshKey, setWalkInRefreshKey] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<string>("PIX");
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [services, setServices] = useState<ServiceItem[]>(OFFICIAL_SERVICES);

  useEffect(() => {
    if (toastMessage) {
      const t = setTimeout(() => setToastMessage(null), 5000);
      return () => clearTimeout(t);
    }
  }, [toastMessage]);

  // Estado das Abas: "GERAL" para o Dono, ou ID do barbeiro logado
  const [activeTab, setActiveTab] = useState<string>(() => {
    return isAdmin ? "GERAL" : (userBarberId || "barbeiro-nando");
  });
  
  // Date filter & Month filter
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  });
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    return `${year}-${month}`;
  });

  // Dados Globais & Mensais (persistidos no PostgreSQL)
  const [expenses, setExpenses] = useState<FinanceExpense[]>([]);
  const [barbers, setBarbers] = useState<FinanceBarberItem[]>([]);
  const [monthlySummary, setMonthlySummary] = useState<MonthlySummaryData | null>(null);

  // Limpeza de cache antigo do localStorage (exclui resquícios antigos)
  const purgeLegacyLocalStorage = () => {
    try {
      if (typeof window === "undefined") return;
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith("barbers_") || key.startsWith("expenses_")) {
          const val = localStorage.getItem(key) || "";
          if (
            val.includes("Maria") ||
            val.includes("Pedro") ||
            val.includes("Lucas") ||
            val.includes("Felipe") ||
            !val.includes("barbeiro-dono")
          ) {
            localStorage.removeItem(key);
          }
        }
      });
    } catch (_) {}
  };

  // Carrega os dados específicos do dia e do mês diretamente do banco PostgreSQL
  const loadDataForDate = async (
    dateStr = selectedDate,
    monthStr = selectedMonth,
    tabOverride = activeTab
  ) => {
    try {
      const storedBarbers = localStorage.getItem(`barbers_${dateStr}`);

      let baseBarbers = BARBERS.map((b) => ({
        id: b.id,
        name: b.name,
        role: b.role,
        avatar: b.avatar,
        cutsToday: 0,
        totalEarned: 0,
        personalExpenses: 0,
        isClosed: false,
        commissionRate: 0.45,
      }));

      const apiBarberParam = isAdmin
        ? tabOverride === "GERAL"
          ? "all"
          : tabOverride
        : userBarberId || "barbeiro-nando";

      try {
        const resDash = await fetch(
          `/api/dashboard?date=${dateStr}&month=${monthStr}&barberId=${apiBarberParam}`,
          { cache: "no-store" }
        );
        if (resDash.ok) {
          const dashData = await resDash.json();
          if (dashData.barberBreakdown) {
            baseBarbers = baseBarbers.map((b) => {
              const matched = (dashData.barberBreakdown as Array<{ id: string; completedApts?: number; revenue?: number; personalExpenses?: number }>).find((item) => item.id === b.id);
              return {
                ...b,
                cutsToday: matched ? matched.completedApts || 0 : 0,
                totalEarned: matched ? matched.revenue || 0 : 0,
                personalExpenses: matched ? matched.personalExpenses || 0 : 0,
              };
            });
          }
          setExpenses(Array.isArray(dashData.dayExpenses) ? dashData.dayExpenses : []);
          setMonthlySummary(dashData.monthlySummary || null);
        }
      } catch {}

      if (storedBarbers && storedBarbers.includes("barbeiro-dono")) {
        try {
          const parsed = JSON.parse(storedBarbers) as Array<{ id: string; isClosed?: boolean; cutsToday?: number; totalEarned?: number }>;
          baseBarbers = baseBarbers.map((b) => {
            const local = parsed.find((p) => p.id === b.id);
            if (local) {
              return {
                ...b,
                isClosed: !!local.isClosed,
                cutsToday: Math.max(b.cutsToday, local.cutsToday || 0),
                totalEarned: Math.max(b.totalEarned, local.totalEarned || 0),
              };
            }
            return b;
          });
        } catch (_) {}
      }

      setBarbers(baseBarbers);
      setServices(OFFICIAL_SERVICES);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) {
      queueMicrotask(() => {
        setActiveTab(userBarberId || "barbeiro-nando");
      });
    }
  }, [isAdmin, userBarberId]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadDataForDate(selectedDate, selectedMonth, activeTab);
    });
  }, [selectedDate, selectedMonth, activeTab, isAdmin, userBarberId]);

  // Função helper para salvar estado atual no localStorage
  const saveToLocal = (newBarbers: FinanceBarberItem[], newExpenses: FinanceExpense[]) => {
    localStorage.setItem(`barbers_${selectedDate}`, JSON.stringify(newBarbers));
    localStorage.setItem(`expenses_${selectedDate}`, JSON.stringify(newExpenses));
  };

  const handleRegisterService = async (overrideService?: ServiceItem) => {
    const targetBarberId = isAdmin ? (selectedBarber?.id || activeTab) : (userBarberId || "barbeiro-nando");
    if (!targetBarberId || targetBarberId === "GERAL") return;

    setWalkInError("");
    const isCashMode = walkInMode === "cash";
    if (!isCashMode && !walkInTime) {
      setWalkInError("Selecione um horário disponível ou marque Atendimento Já Realizado.");
      return;
    }

    const brazilNow = getBrazilNow();
    const effectiveTime = isCashMode
      ? selectedDate === brazilNow.date
        ? brazilNow.time
        : "12:00"
      : walkInTime;

    const chosenService = overrideService || OFFICIAL_SERVICES.find(s => s.id === selectedServiceId) || OFFICIAL_SERVICES[0];
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: chosenService.id,
          barberId: targetBarberId,
          date: `${selectedDate}T${effectiveTime}:00-03:00`,
          isWalkIn: true,
          skipSlotBlock: isCashMode,
          status: "COMPLETED",
          clientName: walkInClientName.trim() || "Cliente Balcão",
          paymentMethod,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWalkInError(data.error || "Não foi possível registrar neste horário.");
        setWalkInRefreshKey((k) => k + 1);
        return;
      }

      await loadDataForDate(selectedDate, selectedMonth, activeTab);
      setIsWalkInModalOpen(false);
      setWalkInClientName("Cliente Balcão");
      setWalkInRefreshKey((k) => k + 1);
      
      const targetName = BARBERS.find(b => b.id === targetBarberId)?.name || "Barbeiro";
      setToastMessage(
        isCashMode
          ? `Atendimento de R$ ${chosenService.price.toFixed(2)} lançado diretamente no caixa de ${targetName.split(" ")[0]}!`
          : `Atendimento das ${effectiveTime} (R$ ${chosenService.price.toFixed(2)}) lançado para ${targetName.split(" ")[0]} e horário indisponibilizado na agenda!`
      );
    } catch (e) {
      console.error("Erro ao registrar balcão:", e);
      setWalkInError("Erro de conexão ao lançar serviço.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReopenCaixa = () => {
    const targetId = isAdmin ? activeTab : (userBarberId || "barbeiro-nando");
    const activeBarber = barbers.find(b => b.id === targetId);
    if (!activeBarber || !activeBarber.isClosed) return;

    if (window.confirm(`Tem certeza que deseja REABRIR o caixa de ${activeBarber.name} para o dia ${selectedDate.split('-').reverse().join('/')}?`)) {
      const newBarbers = barbers.map(b => 
        b.id === targetId 
          ? { ...b, isClosed: false } 
          : b
      );
      setBarbers(newBarbers);
      saveToLocal(newBarbers, expenses);
    }
  };

  const handleCloseCaixa = () => {
    const targetId = isAdmin ? activeTab : (userBarberId || "barbeiro-nando");
    const activeBarber = barbers.find(b => b.id === targetId);
    if (!activeBarber || activeBarber.isClosed) return;

    if (window.confirm(`Tem certeza que deseja fechar o caixa de ${activeBarber.name} para o dia ${selectedDate.split('-').reverse().join('/')}? Isso travará novos lançamentos hoje.`)) {
      const newBarbers = barbers.map(b => 
        b.id === targetId 
          ? { ...b, isClosed: true } 
          : b
      );
      setBarbers(newBarbers);
      saveToLocal(newBarbers, expenses);
    }
  };

  // Lançar Despesa Geral da Casa no Banco (apenas Dono)
  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: desc.trim(),
          amount: Number(amount),
          type: "FIXO",
          date: selectedDate,
        }),
      });
      if (res.ok) {
        setDesc("");
        setAmount("");
        setIsModalOpen(false);
        await loadDataForDate(selectedDate, selectedMonth, activeTab);
        setToastMessage("Despesa da barbearia salva no banco e abatida do lucro mensal!");
      }
    } catch (err) {
      console.error("Erro ao registrar despesa:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Lançar Vale/Despesa Individual do Barbeiro no Banco
  const handleAddVale = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = isAdmin ? activeTab : (userBarberId || "barbeiro-nando");
    const activeBarber = barbers.find(b => b.id === targetId);
    if (!activeBarber || targetId === "GERAL") return;

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description: valeDesc.trim(),
          amount: Number(valeAmount),
          type: "VALE",
          barberId: targetId,
          date: selectedDate,
        }),
      });
      if (res.ok) {
        setValeDesc("");
        setValeAmount("");
        setIsValeModalOpen(false);
        await loadDataForDate(selectedDate, selectedMonth, activeTab);
        setToastMessage(`Despesa/Vale registrado para ${activeBarber.name.split(" ")[0]}!`);
      }
    } catch (err) {
      console.error("Erro ao registrar vale:", err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteDailyExpense = async (id: string) => {
    if (!window.confirm("Excluir este lançamento do caixa?")) return;
    try {
      const res = await fetch(`/api/expenses?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        await loadDataForDate(selectedDate, selectedMonth, activeTab);
      }
    } catch (_) {}
  };

  if (loading) return (
    <div className="flex h-[60vh] items-center justify-center">
      <div className="animate-pulse text-blue-400">
        <Scissors className="w-12 h-12" />
      </div>
    </div>
  );

  // --- MATEMÁTICA FINANCEIRA OFICIAL (45% PARA BARBEIROS INCLUSIVE DONO · 55% CASA / CONTA ADMINISTRAÇÃO JULLY) ---
  const faturamentoBruto = barbers.reduce((acc, curr) => acc + curr.totalEarned, 0);
  const despesasFixas = expenses.filter(e => e.type === "FIXO").reduce((acc, curr) => acc + curr.amount, 0);

  // Comissões dos barbeiros (45% para todos, inclusive o Dono)
  const totalComissoesBarbeiros = barbers.reduce((acc, b) => acc + (b.totalEarned * 0.45), 0);

  // Faturamento/Comissão do Dono (45%)
  const donoBarber = barbers.find(b => b.role === "ADMIN");
  const comissaoDono = donoBarber ? donoBarber.totalEarned * 0.45 : 0;

  // Receita retida pela Casa / Conta Administração - Jully (55% de todos os cortes para cobrir custos mensais)
  const receitaRetidaCasa = barbers.reduce((acc, b) => acc + (b.totalEarned * 0.55), 0);

  // Lucro bruto retido pela casa = 55% de toda a produção
  const lucroBrutoCasa = receitaRetidaCasa;
  
  // Lucro líquido da barbearia após abater despesas fixas
  const lucroLiquidoCasa = lucroBrutoCasa - despesasFixas;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="max-w-[1200px] mx-auto space-y-8 pb-12">
      
      {/* HEADER & TABS */}
      <div className="flex flex-col space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-2">
              {isAdmin ? (
                <span className="text-[10px] bg-gradient-to-r from-blue-700 to-blue-600 text-white font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-full flex items-center gap-1">
                  <Shield className="w-3 h-3" /> Gestão Geral do Dono
                </span>
              ) : (
                <span className="text-[10px] bg-blue-500/20 text-blue-400 border border-blue-500/30 font-bold uppercase tracking-widest px-2.5 py-0.5 rounded-full flex items-center gap-1">
                  <Scissors className="w-3 h-3" /> Caixa Individual do Barbeiro · Comissão 45%
                </span>
              )}
              <span className="text-xs text-gray-400">45% Barbeiros (inclusive Dono) · 55% Casa / Gestão (Jully)</span>
            </div>

            <h2 className="text-3xl md:text-4xl font-serif text-white tracking-tight">
              {isAdmin ? (
                <>Gestão <span className="text-blue-400 italic">Financeira</span></>
              ) : (
                <>Meu Caixa <span className="text-blue-400 italic">Individual</span></>
              )}
            </h2>
            <p className="text-gray-400 mt-1 text-sm">
              {isAdmin
                ? "Controle financeiro geral da casa, lucro retido e fechamento diário por barbeiro."
                : "Acompanhe seus cortes, sua comissão líquida de 45% e o saldo disponível para você hoje."}
            </p>
          </div>

          <div className="flex flex-col gap-1 w-full md:w-auto">
            <label htmlFor="fin-date-filter" className="text-xs text-gray-400 uppercase tracking-widest">Filtrar por data:</label>
            <input 
              id="fin-date-filter"
              name="selectedDate"
              type="date" 
              value={selectedDate}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedDate(val);
                if (val && val.length >= 7) {
                  setSelectedMonth(val.slice(0, 7));
                }
              }}
              className="bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white outline-none focus:border-blue-500 w-full md:w-auto [&::-webkit-calendar-picker-indicator]:invert"
            />
          </div>
        </div>

        {/* NAVEGAÇÃO DAS ABAS (APENAS O DONO PODE MUDAR DE ABA; O BARBEIRO FICA ISOLADO NO SEU CAIXA) */}
        {isAdmin && (
          <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-hide border-b border-white/10">
            <button 
              onClick={() => setActiveTab("GERAL")}
              className={`px-6 py-3 font-bold uppercase tracking-widest text-xs transition-colors relative whitespace-nowrap ${activeTab === "GERAL" ? "text-blue-400" : "text-gray-500 hover:text-white"}`}
            >
              Visão Geral (Casa)
              {activeTab === "GERAL" && <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-[2px] bg-blue-600" />}
            </button>
            
            {barbers.map(barber => {
              const isOwner = barber.role === "ADMIN";
              return (
                <button 
                  key={barber.id}
                  onClick={() => setActiveTab(barber.id)}
                  className={`px-6 py-3 font-bold uppercase tracking-widest text-xs transition-colors relative whitespace-nowrap flex items-center gap-2 ${activeTab === barber.id ? "text-white" : "text-gray-500 hover:text-white"}`}
                >
                  {isOwner ? <Shield className="w-3.5 h-3.5 text-blue-400" /> : <Scissors className="w-3.5 h-3.5 text-blue-400" />}
                  {barber.name.split(" ")[0]}
                  <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${isOwner ? "bg-blue-600 text-white" : "bg-white/10 text-gray-300"}`}>
                    {isOwner ? "Dono" : "45%"}
                  </span>
                  {activeTab === barber.id && <motion.div layoutId="activeTab" className="absolute bottom-0 left-0 right-0 h-[2px] bg-white" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <AnimatePresence mode="wait">
        
        {/* =========================================================================
                     ABA: VISÃO GERAL (CASA) - EXCLUSIVO PARA O DONO (ADMIN)
           ========================================================================= */}
        {isAdmin && activeTab === "GERAL" && (
          <motion.div 
            key="geral"
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
            className="space-y-8"
          >
            <div className="flex justify-end">
              <button 
                onClick={() => setIsModalOpen(true)}
                className="px-6 py-3 bg-blue-600/10 border border-blue-500/30 text-blue-400 hover:bg-blue-600 hover:text-white font-bold uppercase tracking-widest text-xs rounded-xl transition-all flex items-center gap-2 shadow-lg hover:shadow-blue-500/20"
              >
                <TrendingDown className="w-4 h-4" /> Despesa Fixa da Barbearia
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              {/* Faturamento Bruto Total */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
                 <p className="text-gray-400 text-[10px] tracking-widest uppercase mb-4 flex items-center gap-2">
                    <ArrowUpRight className="w-4 h-4" /> Entradas Brutas
                 </p>
                 <h2 className="text-3xl font-serif text-white mb-1">R$ {faturamentoBruto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h2>
                 <p className="text-xs text-gray-500">Produção total somada de toda a equipe.</p>
              </div>

              {/* Comissões a Pagar (45%) */}
              <div className="bg-blue-600/10 border border-blue-500/30 rounded-2xl p-6">
                 <p className="text-blue-400 text-[10px] tracking-widest uppercase mb-4 flex items-center gap-2 font-semibold">
                    <Scissors className="w-4 h-4" /> Comissões a Pagar (45%)
                 </p>
                 <h2 className="text-3xl font-serif text-blue-400 mb-1">R$ {totalComissoesBarbeiros.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h2>
                 <p className="text-xs text-gray-400">Total devido aos barbeiros (inclusive Dono).</p>
              </div>

              {/* Conta Administração - Jully (55%) */}
              <div className="bg-white/5 border border-white/10 rounded-2xl p-6">
                 <p className="text-gray-400 text-[10px] tracking-widest uppercase mb-4 flex items-center gap-2">
                    <Award className="w-4 h-4" /> Conta Administração (55%)
                 </p>
                 <h2 className="text-3xl font-serif text-white mb-1">R$ {receitaRetidaCasa.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h2>
                 <p className="text-xs text-gray-500">Destinado a Jully para cobrir custos mensais da barbearia.</p>
              </div>

              {/* Lucro Líquido da Barbearia */}
              <div className="bg-emerald-500/[0.08] border border-emerald-500/30 rounded-2xl p-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 blur-2xl" />
                <p className="text-emerald-400 font-bold text-[10px] tracking-widest uppercase mb-4 flex items-center gap-2 relative z-10">
                   <Wallet className="w-4 h-4" /> Saldo Líquido da Casa
                </p>
                <h2 className="text-3xl font-serif text-emerald-400 mb-1 relative z-10">R$ {lucroLiquidoCasa.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</h2>
                <p className="text-xs text-emerald-400/70 relative z-10">55% retido menos custos fixos e despesas.</p>
              </div>
            </div>

            {/* EXPENSES LIST (CAIXA FÍSICO) */}
            <div className="bg-white/5 border border-white/10 rounded-3xl p-8">
              <h3 className="text-xl font-serif text-white mb-6 flex items-center gap-2">
                <TrendingDown className="w-5 h-5 text-red-400" /> Saídas e Vales do Caixa (Hoje)
              </h3>
              
              {expenses.length === 0 ? (
                <div className="text-center py-12 text-gray-500 italic">Nenhuma saída ou vale registrado hoje.</div>
              ) : (
                <div className="space-y-3">
                  {expenses.map((exp) => (
                    <div key={exp.id} className="flex items-center justify-between p-4 rounded-xl bg-black/20 border border-white/5">
                      <div className="flex items-center gap-4">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${exp.type === 'VALE' ? 'bg-orange-500/10' : 'bg-red-500/10'}`}>
                          <DollarSign className={`w-4 h-4 ${exp.type === 'VALE' ? 'text-orange-400' : 'text-red-400'}`} />
                        </div>
                        <div>
                          <h4 className="text-white font-medium text-sm">{exp.description}</h4>
                          <span className={`text-[9px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full mt-1 inline-block ${exp.type === 'VALE' ? 'bg-orange-500/20 text-orange-300' : 'bg-white/10 text-gray-400'}`}>
                            {exp.type === 'VALE' ? 'Descontado do Barbeiro' : 'Custo Fixo Barbearia'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-lg font-serif text-red-400">
                          - R$ {exp.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteDailyExpense(String(exp.id))}
                          aria-label={`Excluir despesa ${exp.description}`}
                          className="p-2 rounded-lg bg-white/5 hover:bg-red-500/20 text-gray-400 hover:text-red-300 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* ADMIN RESUMO DOS BARBEIROS (COMISSÕES EXATAS DOS 3 BARBEIROS OFICIAIS) */}
            <div>
              <h3 className="text-xl font-serif text-white mb-6 mt-12 flex items-center gap-2">
                <User className="w-5 h-5 text-blue-400" /> Fechamento Diário por Profissional
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {barbers.map(barber => {
                  const isOwner = barber.role === "ADMIN";
                  const gross = barber.totalEarned;
                  const commissionDue = gross * 0.45;
                  const liquidoAPagar = Math.max(0, commissionDue - barber.personalExpenses);
                  const houseRetained = gross * 0.55;

                  return (
                    <div key={`summary-${barber.id}`} className="bg-black/40 border border-white/5 rounded-2xl p-5 hover:border-white/20 transition-all flex flex-col justify-between">
                      <div>
                        <div className="flex justify-between items-center mb-4 border-b border-white/10 pb-4 gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <img
                              src={barber.avatar || BARBERS.find(b => b.id === barber.id)?.avatar || "/barbeiros/mr-bastos.jpg"}
                              alt={barber.name}
                              width={40}
                              height={40}
                              loading="lazy"
                              className="w-10 h-10 rounded-full object-cover object-top border border-white/20 shrink-0"
                            />
                            <div className="min-w-0">
                              <h4 className="text-white font-bold truncate">{barber.name}</h4>
                              <span className={`text-[9px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full inline-block mt-1 ${isOwner ? "bg-blue-600 text-white" : "bg-blue-500/20 text-blue-400"}`}>
                                {isOwner ? "Proprietário · 45%" : "Comissão 45%"}
                              </span>
                            </div>
                          </div>
                          <button 
                            onClick={() => setActiveTab(barber.id)}
                            className="text-[10px] bg-white/5 hover:bg-blue-600 hover:text-white text-gray-300 px-3 py-1.5 rounded-lg uppercase tracking-widest transition-all"
                          >
                            Abrir Caixa
                          </button>
                        </div>

                        <div className="space-y-2 mb-4">
                          <div className="flex justify-between text-xs text-gray-400">
                            <span>Produção Bruta:</span>
                            <span className="text-white font-mono">R$ {gross.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                          </div>
                          <div className="flex justify-between text-xs text-blue-400">
                            <span>Comissão Calculada (45%):</span>
                            <span className="font-mono font-bold">+ R$ {commissionDue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                          </div>
                          <div className="flex justify-between text-xs text-emerald-400">
                            <span>Casa / Gestão (55%):</span>
                            <span className="font-mono">+ R$ {houseRetained.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                          </div>
                          <div className="flex justify-between text-xs text-red-400">
                            <span>Vales/Descontos:</span>
                            <span className="font-mono">- R$ {barber.personalExpenses.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-white/10 flex justify-between items-center">
                        <span className="text-[10px] text-gray-400 uppercase tracking-widest font-bold">Líquido a Pagar</span>
                        <span className="text-xl font-serif text-blue-400">R$ {liquidoAPagar.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RESUMO MENSAL COMPLETO + DIA A DIA (CASA & BARBEIROS) */}
            <MonthlyFinancialSection
              monthlySummary={monthlySummary}
              selectedMonth={selectedMonth}
              selectedDate={selectedDate}
              isAdmin={isAdmin}
              onChangeMonth={(m) => setSelectedMonth(m)}
              onSelectDate={(d) => {
                setSelectedDate(d);
                if (d.length >= 7) setSelectedMonth(d.slice(0, 7));
              }}
              onSelectBarber={(bId) => setActiveTab(bId)}
              onExpenseMutated={() => loadDataForDate(selectedDate, selectedMonth, activeTab)}
            />
          </motion.div>
        )}

        {/* =========================================================================
                     ABA: CAIXA INDIVIDUAL (BARBEIRO FUNCIONÁRIO OU DONO)
           ========================================================================= */}
        {activeTab !== "GERAL" && (
          <motion.div 
            key={`barber-${activeTab}`}
            initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
            className="space-y-6"
          >
            {(() => {
              // Barbeiro ativo na tela: se for funcionário, SEMPRE ele mesmo
              const currentId = !isAdmin ? (userBarberId || "barbeiro-nando") : activeTab;
              const barber = barbers.find(b => b.id === currentId) || barbers[0];
              if (!barber) return null;

              const isOwner = barber.role === "ADMIN";
              const gross = barber.totalEarned;
              const commissionDue = gross * 0.45;
              const aReceberLivre = Math.max(0, commissionDue - barber.personalExpenses);
              const repasseBarbearia = gross * 0.55;

              return (
                <>
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6 bg-gradient-to-r from-white/5 to-transparent border border-white/10 p-8 rounded-3xl relative overflow-hidden">
                    <div className="relative z-10">
                      <div className="flex items-center gap-3 mb-2">
                        <h2 className="text-3xl font-serif text-white">{barber.name}</h2>
                        <span className={`text-[10px] px-3 py-1 rounded-full uppercase tracking-wider font-bold ${isOwner ? "bg-blue-600 text-white" : "bg-blue-500/20 text-blue-400 border border-blue-500/30"}`}>
                          {isOwner ? "DONO · COMISSÃO 45%" : "COMISSÃO OFICIAL 45%"}
                        </span>
                      </div>
                      <p className="text-gray-400 text-sm">
                        {isOwner 
                          ? "Caixa do proprietário com comissão de 45% e 55% destinado à conta de administração (Jully) para cobrir custos mensais."
                          : "Caixa do barbeiro com cálculo de comissão de 45% e abatimento automático de vales."}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-3 relative z-10">
                      {!barber.isClosed && (
                        <>
                          <button 
                            type="button"
                            onClick={() => {
                              setSelectedBarber(barber);
                              setWalkInError("");
                              setWalkInRefreshKey((k) => k + 1);
                              setIsWalkInModalOpen(true);
                            }}
                            className="px-5 py-3 bg-blue-600 hover:bg-white text-black font-bold uppercase tracking-widest text-xs rounded-xl transition-all flex items-center gap-2 shadow-lg shadow-blue-500/20"
                          >
                            <Plus className="w-4 h-4" /> Registrar Serviço Balcão
                          </button>
                          <button 
                            onClick={() => { setSelectedBarber(barber); setIsValeModalOpen(true); }}
                            className="px-5 py-3 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 font-bold uppercase tracking-widest text-xs rounded-xl transition-colors flex items-center gap-2"
                          >
                            <Receipt className="w-4 h-4" /> Lançar Vale / Desconto
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="bg-white/5 border border-white/5 p-6 rounded-2xl">
                      <p className="text-[10px] text-gray-500 uppercase tracking-widest mb-1">Cortes Hoje</p>
                      <p className="text-2xl font-serif text-white">{barber.cutsToday}</p>
                    </div>

                    <div className="bg-white/5 border border-white/5 p-6 rounded-2xl">
                      <p className="text-[10px] text-gray-400 uppercase tracking-widest mb-1">Produção Bruta (100%)</p>
                      <p className="text-2xl font-serif text-white">R$ {gross.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                    </div>

                    <div className="bg-blue-600/10 border border-blue-500/30 p-6 rounded-2xl">
                      <p className="text-[10px] text-blue-400 uppercase tracking-widest mb-1 font-semibold">
                        Comissão (45%)
                      </p>
                      <p className="text-2xl font-serif text-blue-400">+ R$ {commissionDue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                    </div>

                    <div className="bg-red-500/5 border border-red-500/10 p-6 rounded-2xl">
                      <p className="text-[10px] text-red-400 uppercase tracking-widest mb-1">Vales / Descontos</p>
                      <p className="text-2xl font-serif text-red-400">- R$ {barber.personalExpenses.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                    </div>
                  </div>

                  {/* Card Central de Saldo Líquido do Dia */}
                  <div className={`bg-gradient-to-br from-blue-600/15 via-[#050B14] to-black border border-blue-500/40 rounded-3xl p-10 flex flex-col items-center justify-center text-center relative overflow-hidden ${barber.isClosed ? 'opacity-70' : ''}`}>
                    {barber.isClosed && (
                      <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center z-10 backdrop-blur-sm">
                        <h2 className="text-3xl font-serif text-white transform -rotate-6 uppercase tracking-[0.2em] font-bold border-2 border-white/30 px-8 py-3 rounded-xl mb-6">
                          Caixa Fechado
                        </h2>
                        {isAdmin && (
                          <button 
                            onClick={handleReopenCaixa}
                            className="bg-white/10 hover:bg-white/20 text-white font-bold uppercase tracking-widest text-xs px-6 py-3 rounded-full border border-white/20 transition-all hover:scale-105"
                          >
                            Reabrir Caixa
                          </button>
                        )}
                      </div>
                    )}
                    <p className="text-blue-400 text-xs uppercase tracking-[0.25em] font-bold mb-3 relative z-0">
                      {isOwner ? "Comissão Líquida do Dono Hoje (45% - Vales)" : "Saldo Líquido a Pagar ao Barbeiro Hoje (45% - Vales)"}
                    </p>
                    <h1 className="text-5xl md:text-6xl font-serif text-white mb-6 relative z-0">
                      R$ {aReceberLivre.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </h1>
                    
                    {/* Botão de Fechar Caixa */}
                    <button 
                      onClick={handleCloseCaixa}
                      disabled={barber.isClosed}
                      className={`text-[#050B14] font-bold uppercase tracking-widest text-xs px-10 py-4 rounded-full transition-all relative z-0 ${barber.isClosed ? 'bg-gray-700 text-gray-400 cursor-not-allowed' : 'bg-blue-600 hover:bg-white hover:scale-105 shadow-xl shadow-blue-500/25'}`}
                    >
                      {barber.isClosed ? 'CAIXA FECHADO' : 'Fechar Caixa do Dia'}
                    </button>
                  </div>

                  {/* RESUMO MENSAL INDIVIDUALIZADO + FATURAMENTO DIA A DIA DO BARBEIRO */}
                  <MonthlyFinancialSection
                    monthlySummary={monthlySummary}
                    selectedMonth={selectedMonth}
                    selectedDate={selectedDate}
                    isAdmin={isAdmin}
                    onChangeMonth={(m) => setSelectedMonth(m)}
                    onSelectDate={(d) => {
                      setSelectedDate(d);
                      if (d.length >= 7) setSelectedMonth(d.slice(0, 7));
                    }}
                    onExpenseMutated={() => loadDataForDate(selectedDate, selectedMonth, activeTab)}
                  />
                </>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>

      {/* =========================================================================
                                     MODAIS
         ========================================================================= */}
      
      {/* ADD DESPESA DA CASA MODAL (SOMENTE DONO) */}
      <AnimatePresence>
        {isModalOpen && isAdmin && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80">
            <motion.div initial={{ scale: 0.95, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0, y: 20 }} className="bg-[#050B14] border border-blue-500/30 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl relative">
              <div className="p-8 relative z-10">
                <button onClick={() => setIsModalOpen(false)} className="absolute top-6 right-6 text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                <h2 className="text-2xl font-serif text-white mb-2">Despesa <span className="text-blue-400 italic">da Barbearia</span></h2>
                <p className="text-gray-400 text-xs mb-6">Custos fixos gerais (Água, Luz, Aluguel). Afeta apenas o saldo líquido da casa.</p>
                <form onSubmit={handleAddExpense} className="space-y-4">
                  <input required type="text" placeholder="Descrição (ex: Conta de Energia)" value={desc} onChange={(e) => setDesc(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-blue-500" />
                  <input required type="number" step="0.01" placeholder="Valor (R$)" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-blue-500" />
                  <button type="submit" disabled={isSubmitting} className="w-full py-4 bg-blue-600 hover:bg-white text-black font-bold uppercase tracking-widest text-xs rounded-xl mt-4">Confirmar Custo Fixo</button>
                </form>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ADD VALE DO BARBEIRO MODAL */}
      <AnimatePresence>
        {isValeModalOpen && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80">
            <motion.div initial={{ scale: 0.95, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0, y: 20 }} className="bg-[#050B14] border border-red-500/30 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl relative">
              <div className="p-8 relative z-10">
                <button onClick={() => setIsValeModalOpen(false)} className="absolute top-6 right-6 text-gray-500 hover:text-white"><X className="w-5 h-5" /></button>
                <h2 className="text-2xl font-serif text-white mb-2">Vale / <span className="text-red-400 italic">Desconto em Folha</span></h2>
                <p className="text-gray-400 text-xs mb-6">Será descontado diretamente da comissão de 45% deste profissional no fechamento de hoje.</p>
                <form onSubmit={handleAddVale} className="space-y-4">
                  <input required type="text" placeholder="Motivo do vale (ex: Adiantamento, Lanche)" value={valeDesc} onChange={(e) => setValeDesc(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-red-400" />
                  <input required type="number" step="0.01" placeholder="Valor (R$)" value={valeAmount} onChange={(e) => setValeAmount(e.target.value)} className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white outline-none focus:border-red-400" />
                  <button type="submit" disabled={isSubmitting} className="w-full py-4 bg-red-500/20 border border-red-500/50 hover:bg-red-500 text-white font-bold uppercase tracking-widest text-xs rounded-xl mt-4">Descontar do Caixa</button>
                </form>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* REGISTRAR SERVIÇO (WALK-IN) MODAL - TODOS OS 9 SERVIÇOS E COMBOS COM SELEÇÃO E PROSSEGUIR */}
      {mounted && isWalkInModalOpen && typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
            <motion.div initial={{ scale: 0.95, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0, y: 20 }} className="bg-[#050B14] border border-blue-500/40 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl relative max-h-[90vh] flex flex-col">
              {/* Header */}
              <div className="p-6 md:p-8 pb-4 relative z-10 shrink-0 border-b border-white/10">
                <button onClick={() => setIsWalkInModalOpen(false)} className="absolute top-6 right-6 text-gray-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
                <div className="flex items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-600/20 text-blue-400 border border-blue-500/30">
                    Lançamento Direto
                  </span>
                </div>
                <h2 className="text-2xl font-serif text-white">Registrar <span className="text-blue-400 italic">Serviço Balcão</span></h2>
                <p className="text-gray-400 text-xs mt-1">
                  Adicionar ao caixa de <strong className="text-white">{isAdmin ? (selectedBarber?.name || "Barbeiro") : session?.user?.name}</strong> para {selectedDate.split('-').reverse().join('/')}.
                </p>
              </div>

              {/* Scroll Body */}
              <div className="p-6 md:p-8 pt-4 overflow-y-auto space-y-5 relative z-10 flex-1">
                {/* 1. Escolha de Serviços */}
                <div>
                  <label className="block text-gray-400 text-xs uppercase tracking-wider mb-2 font-medium">
                    1. Selecione o Serviço
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {OFFICIAL_SERVICES.map(svc => {
                      const isSelected = svc.id === selectedServiceId;
                      const rate = 0.45;
                      const commissionValue = svc.price * rate;

                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => setSelectedServiceId(svc.id)}
                          className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between ${
                            isSelected 
                              ? "border-blue-500 bg-blue-600/15 shadow-lg shadow-blue-500/15 ring-1 ring-blue-500" 
                              : "border-white/10 hover:border-white/30 bg-white/[0.02] hover:bg-white/[0.05]"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <div className={`w-5 h-5 rounded-full flex items-center justify-center border text-[10px] ${
                              isSelected ? "border-blue-500 bg-gradient-to-r from-blue-700 to-blue-600 text-white" : "border-white/20 text-transparent"
                            }`}>
                              ✓
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5">
                                <h4 className="text-white text-xs font-semibold">{svc.name}</h4>
                                {svc.isCombo && (
                                  <span className="text-[8px] bg-blue-600/20 text-blue-400 px-1 py-0.2 rounded font-bold uppercase">
                                    Combo
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-gray-500">
                                Comissão (45%): R$ {commissionValue.toFixed(2)}
                              </p>
                            </div>
                          </div>
                          <span className="text-blue-400 font-mono font-bold text-xs">R$ {svc.price}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 1.5 Horário da Agenda para Reservar/Indisponibilizar ou Lançamento Já Realizado */}
                <WalkInSlotPicker
                  date={selectedDate}
                  barberId={isAdmin ? (selectedBarber?.id || activeTab) : (userBarberId || "barbeiro-nando")}
                  barberName={(isAdmin ? (selectedBarber?.name || "Barbeiro") : (session?.user?.name || "Barbeiro")).split(" ")[0]}
                  selectedTime={walkInTime}
                  onSelectTime={(t) => {
                    setWalkInTime(t);
                    setWalkInError("");
                  }}
                  refreshTrigger={walkInRefreshKey}
                  allowRetroactiveCashMode={true}
                  walkInMode={walkInMode}
                  onChangeWalkInMode={(mode) => {
                    setWalkInMode(mode);
                    setWalkInError("");
                  }}
                />

                {/* 2. Forma de Pagamento */}
                <div>
                  <label className="block text-gray-400 text-xs uppercase tracking-wider mb-2 font-medium">
                    2. Forma de Pagamento
                  </label>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {[
                      { id: "PIX", label: "PIX", icon: Sparkles },
                      { id: "DINHEIRO", label: "Dinheiro", icon: Banknote },
                      { id: "CARTAO_DEBITO", label: "Débito", icon: CreditCard },
                      { id: "CARTAO_CREDITO", label: "Crédito", icon: CreditCard },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id)}
                        className={`py-2.5 px-3 rounded-xl text-xs font-medium border transition-all flex items-center justify-center gap-1.5 ${
                          paymentMethod === m.id
                            ? "border-blue-500 bg-blue-600/20 text-blue-400 font-bold"
                            : "border-white/10 text-gray-400 hover:text-white hover:border-white/20"
                        }`}
                      >
                        <m.icon className="w-3.5 h-3.5" />
                        <span>{m.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2.5 Nome do Cliente (Opcional) */}
                <div>
                  <label htmlFor="fin-walkin-client-name" className="block text-gray-400 text-xs uppercase tracking-wider mb-1.5 font-medium">
                    Nome ou Identificação (Opcional)
                  </label>
                  <input
                    id="fin-walkin-client-name"
                    name="walkInClientName"
                    type="text"
                    value={walkInClientName}
                    onChange={(e) => setWalkInClientName(e.target.value)}
                    placeholder="Cliente Balcão"
                    className="w-full bg-white/[0.03] border border-white/10 rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* 3. Resumo Financeiro */}
                {(() => {
                  const activeSvc = OFFICIAL_SERVICES.find(s => s.id === selectedServiceId) || OFFICIAL_SERVICES[0];
                  const rate = 0.45;
                  const commVal = activeSvc.price * rate;
                  const houseVal = activeSvc.price * 0.55;

                  return (
                    <div className="p-4 rounded-2xl bg-blue-600/10 border border-blue-500/30 space-y-1.5 text-xs">
                      <div className="flex justify-between items-center text-gray-300">
                        <span>Valor do Serviço ({activeSvc.name}):</span>
                        <strong className="text-white font-mono text-sm">R$ {activeSvc.price.toFixed(2)}</strong>
                      </div>
                      <div className="flex justify-between items-center text-blue-400">
                        <span>Comissão a creditar (45%):</span>
                        <strong className="text-blue-400 font-mono text-sm">R$ {commVal.toFixed(2)}</strong>
                      </div>
                      <div className="flex justify-between items-center text-emerald-400 text-[11px] pt-1 border-t border-white/10">
                        <span>Casa / Administração - Jully (55%):</span>
                        <span className="font-mono font-bold">R$ {houseVal.toFixed(2)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Footer */}
              <div className="p-6 md:p-8 pt-3 border-t border-white/10 shrink-0 space-y-2">
                {walkInError && (
                  <p role="alert" className="text-xs text-red-400 font-medium bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">
                    {walkInError}
                  </p>
                )}
                {(() => {
                  const activeSvc = OFFICIAL_SERVICES.find(s => s.id === selectedServiceId) || OFFICIAL_SERVICES[0];
                  return (
                    <button
                      type="button"
                      disabled={isSubmitting || (walkInMode === "slot" && !walkInTime)}
                      onClick={() => handleRegisterService()}
                      className="w-full py-3.5 rounded-xl bg-blue-600 hover:bg-white text-[#050B14] font-bold text-xs uppercase tracking-wider transition-all duration-300 shadow-xl shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {isSubmitting ? (
                        <>
                          <div className="w-4 h-4 border-2 border-[#050B14] border-t-transparent rounded-full animate-spin" />
                          <span>Lançando no Caixa...</span>
                        </>
                      ) : (
                        <>
                          <Scissors className="w-4 h-4" />
                          <span>Prosseguir e Lançar no Caixa · R$ {activeSvc.price.toFixed(2)}</span>
                        </>
                      )}
                    </button>
                  );
                })()}

                <button 
                  type="button" 
                  onClick={() => setIsWalkInModalOpen(false)}
                  className="w-full text-center text-[11px] uppercase tracking-widest text-gray-500 hover:text-white transition-colors py-1"
                >
                  Cancelar
                </button>
              </div>
            </motion.div>
          </motion.div>
        </AnimatePresence>,
        document.body
      )}

    </motion.div>
  );
}
