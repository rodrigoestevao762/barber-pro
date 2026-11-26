"use client";

import React, { useEffect, useState } from "react";
import { Clock, Lock, Coffee, CheckCircle2, AlertCircle, Ban } from "lucide-react";

export interface WalkInSlotStatus {
  time: string;
  status: "available" | "booked" | "past" | "lunch" | "closed";
  isSelectable: boolean;
  isLunch?: boolean;
  isBooked?: boolean;
  isPast?: boolean;
  isClosed?: boolean;
}

interface WalkInSlotPickerProps {
  date: string;
  barberId: string;
  barberName?: string;
  selectedTime: string;
  onSelectTime: (time: string) => void;
  refreshTrigger?: number;
}

export default function WalkInSlotPicker({
  date,
  barberId,
  barberName,
  selectedTime,
  onSelectTime,
  refreshTrigger = 0,
}: WalkInSlotPickerProps) {
  const [slots, setSlots] = useState<WalkInSlotStatus[]>([]);
  const [closedReason, setClosedReason] = useState<string>("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const loadSlots = async () => {
      if (!date || !barberId) return;
      setLoading(true);
      try {
        const res = await fetch(
          `/api/appointments/available?date=${encodeURIComponent(date)}&barberId=${encodeURIComponent(barberId)}&includeSlotStatuses=true`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;

        const list: WalkInSlotStatus[] = Array.isArray(data.slotStatuses)
          ? data.slotStatuses
          : [];
        setSlots(list);
        setClosedReason(data.dayClosedReason || data.reason || "");

        // Mantém o horário selecionado apenas se ainda estiver estritamente livre (`available`);
        // caso contrário, seleciona automaticamente o primeiro horário livre futuro da agenda
        const stillValid = list.find((s) => s.time === selectedTime && s.status === "available");
        if (!stillValid) {
          const firstFree = list.find((s) => s.status === "available");
          onSelectTime(firstFree ? firstFree.time : "");
        }
      } catch (err) {
        console.error("Erro ao carregar horários do balcão:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    loadSlots();
    return () => {
      cancelled = true;
    };
  }, [date, barberId, refreshTrigger]);

  const dateFormatted = date ? date.split("-").reverse().join("/") : "";
  const freeCount = slots.filter((s) => s.status === "available").length;

  return (
    <fieldset className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <legend className="text-gray-400 text-xs uppercase tracking-wider font-medium flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-blue-400" />
          Horário do Atendimento (Bloqueia na Agenda)
        </legend>
        {!loading && (
          <span className={`text-[11px] font-semibold ${freeCount > 0 ? "text-blue-400" : "text-red-400"}`}>
            {freeCount} horário(s) disponível(is)
          </span>
        )}
      </div>

      {loading ? (
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-12 rounded-xl bg-white/[0.04] border border-white/5 animate-pulse"
            />
          ))}
        </div>
      ) : slots.length === 0 ? (
        <p className="text-xs text-gray-400 p-3 rounded-xl bg-white/[0.03] border border-white/10">
          Não foi possível carregar a grade de horários.
        </p>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {slots.map((slot) => {
            const isSelected = selectedTime === slot.time && slot.status === "available";
            const isDisabled = !slot.isSelectable || slot.status !== "available";

            return (
              <button
                key={slot.time}
                type="button"
                disabled={isDisabled}
                aria-pressed={isSelected}
                onClick={() => {
                  if (!isDisabled) onSelectTime(slot.time);
                }}
                className={`py-2.5 px-2 rounded-xl border text-center transition-all flex flex-col items-center justify-center min-h-[48px] ${
                  isSelected
                    ? "bg-blue-600 border-blue-400 text-white shadow-lg shadow-blue-600/30 ring-1 ring-blue-400 cursor-pointer"
                    : slot.status === "booked"
                    ? "bg-red-500/[0.08] border-red-500/25 text-red-300/65 cursor-not-allowed"
                    : slot.status === "past"
                    ? "bg-white/[0.015] border-white/5 text-gray-600 cursor-not-allowed opacity-55"
                    : slot.status === "lunch"
                    ? "bg-amber-500/[0.06] border-amber-500/20 text-amber-400/60 cursor-not-allowed"
                    : slot.status === "closed"
                    ? "bg-white/[0.015] border-white/5 text-gray-600 cursor-not-allowed opacity-55"
                    : "bg-white/[0.03] border-white/10 text-gray-200 hover:border-blue-500/60 hover:bg-blue-600/10 cursor-pointer"
                }`}
              >
                <span className={`font-mono text-xs font-bold leading-none ${slot.status === "past" ? "line-through" : ""}`}>
                  {slot.time}
                </span>
                <span className="text-[9px] uppercase tracking-wider font-semibold mt-1 flex items-center gap-0.5">
                  {slot.status === "booked" ? (
                    <>
                      <Lock className="w-2.5 h-2.5" /> Ocupado
                    </>
                  ) : slot.status === "past" ? (
                    <>
                      <Ban className="w-2.5 h-2.5" /> Passou
                    </>
                  ) : slot.status === "lunch" ? (
                    <>
                      <Coffee className="w-2.5 h-2.5" /> Almoço
                    </>
                  ) : slot.status === "closed" ? (
                    "Fechado"
                  ) : isSelected ? (
                    <>
                      <CheckCircle2 className="w-2.5 h-2.5" /> Marcado
                    </>
                  ) : (
                    "Livre"
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {selectedTime ? (
        <div className="p-3 rounded-xl border bg-blue-600/10 border-blue-500/30 text-blue-200 text-[11px] flex items-start gap-2">
          <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-400" />
          <span>
            Ao confirmar, o horário das <strong className="text-white">{selectedTime}</strong>{" "}
            ({dateFormatted}) ficará <strong className="text-white">indisponível na agenda</strong>{" "}
            {barberName ? `de ${barberName}` : "deste barbeiro"}.
          </span>
        </div>
      ) : !loading ? (
        <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-[11px] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            {closedReason ||
              `Não há mais horários futuros livres em ${dateFormatted} para este profissional.`}
          </span>
        </div>
      ) : null}
    </fieldset>
  );
}
