"use client";

import React, { useId, useState } from "react";
import { CalendarOff, Plus, X, AlertTriangle, CheckCircle2, Calendar } from "lucide-react";
import { getBrazilNow } from "@/lib/timezone";
import { addDaysYYYYMMDD, formatDateBrShort, getWeekdayShortPt } from "@/lib/owner-shift";

interface FutureDaysOffControlProps {
  barberId: string;
  barberName: string;
  scheduledDaysOff: string[];
  onScheduleUpdated: (message: string, warning?: string | null) => Promise<void> | void;
}

export default function FutureDaysOffControl({
  barberId,
  barberName,
  scheduledDaysOff,
  onScheduleUpdated,
}: FutureDaysOffControlProps) {
  const todayStr = getBrazilNow().date;
  const tomorrowStr = addDaysYYYYMMDD(todayStr, 1);

  const startInputId = useId();
  const endInputId = useId();

  const [startDate, setStartDate] = useState<string>(tomorrowStr);
  const [endDate, setEndDate] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [removingDate, setRemovingDate] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState("");

  const handleScheduleFutureOff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setWarningMsg(null);
    setSuccessMsg("");

    if (!startDate) {
      setErrorMsg("Escolha a data da folga.");
      return;
    }
    if (startDate < todayStr) {
      setErrorMsg("Selecione uma data a partir de hoje.");
      return;
    }
    if (endDate && endDate < startDate) {
      setErrorMsg("A data final deve ser igual ou posterior à data inicial.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/barbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barberId,
          startDate,
          endDate: endDate || undefined,
          isDateClosed: true,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Não foi possível agendar a folga futura.");
        return;
      }

      const msg = data.message || `Folga futura registrada para ${barberName}.`;
      setSuccessMsg(msg);
      if (data.existingAppointmentsWarning) {
        setWarningMsg(data.existingAppointmentsWarning);
      }
      setEndDate("");
      await onScheduleUpdated(msg, data.existingAppointmentsWarning || null);
    } catch {
      setErrorMsg("Erro de conexão ao registrar folga futura.");
    } finally {
      setSaving(false);
    }
  };

  const handleReopenDate = async (dateStr: string) => {
    setErrorMsg("");
    setWarningMsg(null);
    setSuccessMsg("");
    setRemovingDate(dateStr);

    try {
      const res = await fetch("/api/barbers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          barberId,
          date: dateStr,
          isDateClosed: false,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Erro ao remover folga.");
        return;
      }

      const msg = data.message || `Dia ${formatDateBrShort(dateStr)} reaberto na agenda.`;
      setSuccessMsg(msg);
      await onScheduleUpdated(msg, null);
    } catch {
      setErrorMsg("Erro de conexão ao reabrir a data.");
    } finally {
      setRemovingDate(null);
    }
  };

  return (
    <div className="bg-[#081221] border border-blue-900/50 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 shadow-xl shadow-black/40">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start sm:items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              scheduledDaysOff.length > 0
                ? "bg-red-500/15 border-red-500/35 text-red-400"
                : "bg-blue-950/60 border-blue-900/40 text-blue-400"
            }`}
          >
            <CalendarOff className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-white">Folgas Futuras Programadas</p>
              <span className="text-[10px] font-black uppercase tracking-wider bg-blue-500/15 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded-md">
                {barberName}
              </span>
              {scheduledDaysOff.length > 0 && (
                <span className="text-[10px] font-bold uppercase tracking-wider bg-red-500/20 text-red-300 border border-red-500/30 px-2 py-0.5 rounded-full">
                  {scheduledDaysOff.length} dia(s) bloqueado(s)
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Marque datas ou períodos futuros de folga antecipadamente, sem precisar esperar chegar o dia.
            </p>
          </div>
        </div>
      </div>

      <form
        onSubmit={handleScheduleFutureOff}
        className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-3 border-t border-blue-900/30"
      >
        <div className="sm:col-span-4 space-y-1.5">
          <label
            htmlFor={startInputId}
            className="text-[10px] uppercase tracking-wider font-bold text-slate-300 block"
          >
            Data da folga
          </label>
          <input
            id={startInputId}
            type="date"
            min={todayStr}
            value={startDate}
            onChange={(e) => {
              const val = e.target.value;
              setStartDate(val);
              if (endDate && val && endDate < val) {
                setEndDate("");
              }
            }}
            className="w-full min-h-[44px] bg-[#050B14] border border-blue-900/50 rounded-xl px-3.5 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-400 [color-scheme:dark]"
            required
          />
        </div>

        <div className="sm:col-span-4 space-y-1.5">
          <label
            htmlFor={endInputId}
            className="text-[10px] uppercase tracking-wider font-bold text-slate-400 block"
          >
            Até (opcional · vários dias)
          </label>
          <input
            id={endInputId}
            type="date"
            min={startDate || todayStr}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full min-h-[44px] bg-[#050B14] border border-blue-900/40 rounded-xl px-3.5 py-2 text-sm text-white font-mono focus:outline-none focus:border-blue-400 [color-scheme:dark]"
          />
        </div>

        <div className="sm:col-span-4">
          <button
            type="submit"
            disabled={saving}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-700 to-blue-600 hover:from-blue-600 hover:to-blue-500 text-white font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-2 shadow-lg shadow-blue-900/30 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? "Salvando..." : endDate ? "Agendar Período" : "Agendar Folga Futura"}</span>
          </button>
        </div>
      </form>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/35 text-red-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {warningMsg && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{warningMsg}</span>
        </div>
      )}

      {successMsg && !errorMsg && (
        <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="pt-2 border-t border-blue-900/30">
        {scheduledDaysOff.length === 0 ? (
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>Nenhuma folga futura agendada para {barberName}.</span>
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {scheduledDaysOff.map((dateStr) => {
              const weekday = getWeekdayShortPt(dateStr);
              const dateBr = formatDateBrShort(dateStr);
              const isRemoving = removingDate === dateStr;
              return (
                <div
                  key={dateStr}
                  className="inline-flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-xl bg-red-500/15 border border-red-500/30 text-red-200 text-xs font-semibold"
                >
                  <span>
                    {weekday} · {dateBr}
                  </span>
                  <button
                    type="button"
                    disabled={isRemoving}
                    onClick={() => handleReopenDate(dateStr)}
                    title={`Remover folga e reabrir dia ${dateBr}`}
                    aria-label={`Remover folga do dia ${dateBr}`}
                    className="p-1.5 rounded-lg hover:bg-red-500/25 text-red-300 hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
