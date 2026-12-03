"use client";

import React, { useEffect, useRef, useState } from "react";
import { Clock, Lock, Coffee, CheckCircle2, AlertCircle, Ban, Scissors } from "lucide-react";
import { getBrazilNow } from "@/lib/timezone";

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
  allowRetroactiveCashMode?: boolean;
  walkInMode?: "slot" | "cash";
  onChangeWalkInMode?: (mode: "slot" | "cash") => void;
}

export default function WalkInSlotPicker({
  date,
  barberId,
  barberName,
  selectedTime,
  onSelectTime,
  refreshTrigger = 0,
  allowRetroactiveCashMode = false,
  walkInMode = "slot",
  onChangeWalkInMode,
}: WalkInSlotPickerProps) {
  const [slots, setSlots] = useState<WalkInSlotStatus[]>([]);
  const [closedReason, setClosedReason] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const brazilToday = getBrazilNow().date;
  const canUseCashMode = allowRetroactiveCashMode && Boolean(date) && date <= brazilToday;

  useEffect(() => {
    if (!canUseCashMode && walkInMode === "cash" && onChangeWalkInMode) {
      onChangeWalkInMode("slot");
    }
  }, [canUseCashMode, walkInMode, onChangeWalkInMode]);

  const selectedTimeRef = useRef(selectedTime);
  const onSelectTimeRef = useRef(onSelectTime);
  useEffect(() => {
    selectedTimeRef.current = selectedTime;
    onSelectTimeRef.current = onSelectTime;
  }, [selectedTime, onSelectTime]);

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

        const stillValid = list.find(
          (s) => s.time === selectedTimeRef.current && s.status === "available"
        );
        if (!stillValid) {
          const firstFree = list.find((s) => s.status === "available");
          onSelectTimeRef.current(firstFree ? firstFree.time : "");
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
    <div className="space-y-3">
      {canUseCashMode && onChangeWalkInMode && (
        <fieldset className="space-y-2">
          <legend className="text-gray-400 text-xs uppercase tracking-wider font-medium">
            Tipo de Lançamento no Balcão
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label
              className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer min-h-[48px] ${
                walkInMode === "slot"
                  ? "bg-blue-600/15 border-blue-500 text-white"
                  : "bg-white/[0.02] border-white/10 text-gray-300 hover:border-white/25"
              }`}
            >
              <input
                type="radio"
                name="walkInMode"
                value="slot"
                checked={walkInMode === "slot"}
                onChange={() => onChangeWalkInMode("slot")}
                className="mt-0.5 accent-blue-500"
              />
              <div>
                <span className="text-xs font-bold block">Marcar na Agenda</span>
                <span className="text-[10px] text-gray-400 block">
                  Horários livres (hora atual aberta até :59) e bloqueia na agenda
                </span>
              </div>
            </label>

            <label
              className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 cursor-pointer min-h-[48px] ${
                walkInMode === "cash"
                  ? "bg-emerald-500/15 border-emerald-500 text-white"
                  : "bg-white/[0.02] border-white/10 text-gray-300 hover:border-white/25"
              }`}
            >
              <input
                type="radio"
                name="walkInMode"
                value="cash"
                checked={walkInMode === "cash"}
                onChange={() => onChangeWalkInMode("cash")}
                className="mt-0.5 accent-emerald-500"
              />
              <div>
                <span className="text-xs font-bold block">Atendimento Já Realizado</span>
                <span className="text-[10px] text-gray-400 block">
                  Lança direto no caixa (mais cedo, sábado ou ontem)
                </span>
              </div>
            </label>
          </div>
        </fieldset>
      )}

      {walkInMode === "cash" && canUseCashMode ? (
        <div className="p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-200 text-xs flex items-start gap-2.5">
          <Scissors className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
          <span>
            Será lançado diretamente no caixa e na comissão de 45% de{" "}
            <strong className="text-white">{barberName || "Barbeiro"}</strong> em{" "}
            <strong className="text-white">{dateFormatted}</strong>, sem travar horários futuros da agenda.
          </span>
        </div>
      ) : (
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
            <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-200 text-[11px] space-y-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>
                  {closedReason ||
                    `Não há horários futuros disponíveis na agenda de ${dateFormatted}.`}
                </span>
              </div>
              {canUseCashMode && onChangeWalkInMode && (
                <button
                  type="button"
                  onClick={() => onChangeWalkInMode("cash")}
                  className="w-full py-2 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500 text-emerald-300 hover:text-[#050B14] border border-emerald-500/40 font-bold text-[11px] transition-colors cursor-pointer"
                >
                  Cliente já foi atendido? Clique para lançar direto no Caixa →
                </button>
              )}
            </div>
          ) : null}
        </fieldset>
      )}
    </div>
  );
}
