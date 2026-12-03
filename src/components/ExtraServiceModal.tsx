"use client";

import React, { useState } from "react";
import { Plus, X, Scissors, Trash2, Sparkles, AlertCircle } from "lucide-react";
import { OFFICIAL_SERVICES } from "@/lib/services";
import { ExtraServiceItem } from "@/lib/appointment-extras";
import { getDisplayTime } from "@/lib/timezone";

export interface ExtraServiceAppointment {
  id: string;
  date: string | Date;
  barberId?: string | null;
  barber?: { id?: string; name?: string | null } | null;
  user?: { name?: string | null; phone?: string | null } | null;
  service?: { id?: string; name?: string | null; price?: number | null } | null;
  baseService?: { id?: string; name?: string | null; price?: number | null } | null;
  extraServicesList?: ExtraServiceItem[];
}

interface ExtraServiceModalProps {
  appointment: ExtraServiceAppointment | null;
  onClose: () => void;
  onUpdated: (message: string, updatedAppointment?: ExtraServiceAppointment) => Promise<void> | void;
}

export default function ExtraServiceModal({
  appointment,
  onClose,
  onUpdated,
}: ExtraServiceModalProps) {
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [removingIndex, setRemovingIndex] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>("");

  if (!appointment) return null;

  const baseService = appointment.baseService || appointment.service || {
    name: "Serviço",
    price: 0,
  };
  const extras: ExtraServiceItem[] = Array.isArray(appointment.extraServicesList)
    ? appointment.extraServicesList
    : [];

  const basePrice = Number(baseService.price || 0);
  const extrasTotal = extras.reduce((sum, e) => sum + Number(e.price || 0), 0);
  const totalPrice = basePrice + extrasTotal;
  const totalCommission = totalPrice * 0.45;
  const aptTime = getDisplayTime(appointment.date);

  const handleAddExtra = async (serviceId: string) => {
    setErrorMsg("");
    setSubmittingId(serviceId);
    try {
      const res = await fetch("/api/dashboard", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: appointment.id,
          action: "ADD_EXTRA_SERVICE",
          extraServiceId: serviceId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Não foi possível adicionar o serviço extra.");
        return;
      }
      const addedSvc = OFFICIAL_SERVICES.find((s) => s.id === serviceId);
      await onUpdated(
        `Serviço extra "${addedSvc?.name || "Extra"}" adicionado ao atendimento de ${appointment.user?.name || "Cliente"}!`,
        data.updated
      );
    } catch {
      setErrorMsg("Erro de conexão ao adicionar serviço extra.");
    } finally {
      setSubmittingId(null);
    }
  };

  const handleRemoveExtra = async (idx: number) => {
    setErrorMsg("");
    setRemovingIndex(idx);
    try {
      const res = await fetch("/api/dashboard", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: appointment.id,
          action: "REMOVE_EXTRA_SERVICE",
          extraIndex: idx,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Não foi possível remover o serviço extra.");
        return;
      }
      await onUpdated("Serviço extra removido do atendimento.", data.updated);
    } catch {
      setErrorMsg("Erro de conexão ao remover serviço extra.");
    } finally {
      setRemovingIndex(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="extra-service-modal-title"
      className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md"
    >
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg bg-[#050B14] border border-blue-500/40 rounded-3xl p-6 sm:p-7 shadow-2xl max-h-[90dvh] flex flex-col">
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/10 shrink-0">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-blue-600/20 text-blue-300 border border-blue-500/35">
              <Sparkles className="w-3 h-3" /> Serviço Extra no Atendimento
            </span>
            <h3 id="extra-service-modal-title" className="text-xl sm:text-2xl font-serif text-white mt-1.5">
              {appointment.user?.name || "Cliente"}{" "}
              <span className="text-blue-400 font-mono text-base">· {aptTime}</span>
            </h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Adicione serviços extras realizados durante o atendimento (ex.: Sobrancelha, Barba, Pezinho).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de serviço extra"
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto overscroll-contain py-4 space-y-5 pr-1">
          {/* Resumo Atual */}
          <div className="p-4 rounded-2xl bg-[#081221] border border-white/10 space-y-2.5 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-gray-400">Serviço principal:</span>
              <span className="text-white font-semibold">
                {baseService.name} · R$ {basePrice.toFixed(2)}
              </span>
            </div>

            {extras.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <p className="text-[10px] uppercase tracking-wider text-blue-300 font-bold">
                  Serviços Extras Adicionados ({extras.length})
                </p>
                <ul className="space-y-1.5">
                  {extras.map((ex, idx) => (
                    <li
                      key={`${ex.id}-${idx}`}
                      className="flex items-center justify-between gap-2 bg-blue-600/10 border border-blue-500/25 rounded-xl px-3 py-2"
                    >
                      <span className="text-white font-medium">
                        + {ex.name}{" "}
                        <strong className="text-blue-300 font-mono ml-1">
                          R$ {Number(ex.price || 0).toFixed(2)}
                        </strong>
                      </span>
                      <button
                        type="button"
                        disabled={removingIndex === idx}
                        onClick={() => handleRemoveExtra(idx)}
                        aria-label={`Remover serviço extra ${ex.name}`}
                        className="p-1 rounded-lg text-red-300 hover:text-white hover:bg-red-500/30 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="pt-2.5 border-t border-white/10 flex flex-wrap justify-between items-center gap-2">
              <div>
                <span className="text-gray-400 block text-[10px] uppercase">Total do Atendimento</span>
                <strong className="text-lg font-serif text-white">
                  R$ {totalPrice.toFixed(2)}
                </strong>
              </div>
              <div className="text-right">
                <span className="text-blue-300 block text-[10px] uppercase">Comissão (45%)</span>
                <strong className="text-base font-mono text-blue-400">
                  R$ {totalCommission.toFixed(2)}
                </strong>
              </div>
            </div>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="text-xs text-red-300 bg-red-500/15 border border-red-500/35 rounded-xl px-3 py-2.5 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </p>
          )}

          {/* Grade de Serviços para Adicionar */}
          <div>
            <p className="text-xs text-gray-400 uppercase tracking-wider font-medium mb-2.5">
              Toque no serviço extra para adicionar:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {OFFICIAL_SERVICES.map((svc) => {
                const isBusy = submittingId === svc.id;
                return (
                  <button
                    key={svc.id}
                    type="button"
                    disabled={Boolean(submittingId)}
                    onClick={() => handleAddExtra(svc.id)}
                    className="p-3 rounded-xl border border-white/10 bg-white/[0.02] hover:bg-blue-600/15 hover:border-blue-500/50 text-left transition-all flex items-center justify-between gap-2 disabled:opacity-50 cursor-pointer min-h-[48px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-6 h-6 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center shrink-0">
                        {isBusy ? (
                          <span className="w-3 h-3 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <span className="text-xs font-semibold text-white truncate">
                        {svc.name}
                      </span>
                    </div>
                    <span className="text-xs font-mono font-bold text-blue-400 shrink-0">
                      + R$ {svc.price}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Rodapé */}
        <div className="pt-3 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 rounded-xl bg-white/10 hover:bg-white text-white hover:text-[#050B14] font-bold uppercase tracking-widest text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <Scissors className="w-4 h-4" />
            <span>Concluir e Voltar</span>
          </button>
        </div>
      </div>
    </div>
  );
}
