"use client";

import { type ElementType, type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import { Ban, CalendarDays, Clock3, Loader2, Trash2, UserRound, X } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

/* ============================================================
   BLOQUEIO DE HORÁRIO

   Cria um bloqueio (block = null) ou mostra/remove um
   bloqueio existente. A permissão real fica no RLS da
   tabela schedule_blocks; aqui só ajustamos a interface.
============================================================ */

const RECEPTION_PROFILE_ID = "e4a48918-8e8b-41a9-8dbc-4c28c7c3003d";

export type ScheduleBlock = {
  id: string;
  professionalId: string;
  professionalName: string;
  startAt: string;
  endAt: string;
  reason: string | null;
};

type ScheduleBlockModalProps = {
  open: boolean;
  block: ScheduleBlock | null;
  initialDate: string | null;
  currentUserRole: "admin" | "professional";
  isReceptionist: boolean;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
};

type Professional = {
  id: string;
  profile_id: string | null;
  display_name: string;
};

export default function ScheduleBlockModal({
  open,
  block,
  initialDate,
  currentUserRole,
  isReceptionist,
  onClose,
  onChanged,
}: ScheduleBlockModalProps) {
  const supabase = useMemo(() => createClient(), []);

  const canChooseProfessional = currentUserRole === "admin" || isReceptionist;

  const [professionals, setProfessionals] = useState<Professional[]>([]);
  const [professionalId, setProfessionalId] = useState("");
  const [date, setDate] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /* Carrega profissionais e preenche o formulário ao abrir. */
  useEffect(() => {
    if (!open || block) {
      return;
    }

    let cancelled = false;

    const [initialDay, initialTime] = splitDateTime(initialDate);

    async function load() {
      const { data, error: loadError } = await supabase
        .from("professionals")
        .select("id, profile_id, display_name")
        .eq("active", true)
        .order("display_name");

      if (cancelled) {
        return;
      }

      // Valores iniciais definidos depois do await, fora do corpo síncrono do efeito.
      setDate(initialDay);
      setStartTime(initialTime);
      setEndTime(initialTime ? addMinutes(initialTime, 60) : "");
      setAllDay(false);
      setReason("");
      setError("");

      if (loadError) {
        console.error("Erro ao carregar profissionais:", loadError);
        setError("Não foi possível carregar as profissionais.");
        return;
      }

      const rows = ((data ?? []) as Professional[]).filter(
        (professional) => professional.profile_id !== RECEPTION_PROFILE_ID
      );

      setProfessionals(rows);

      if (!canChooseProfessional) {
        // Pelo RLS, a profissional enxerga só o próprio cadastro.
        if (rows.length === 1) {
          setProfessionalId(rows[0].id);
        } else {
          setError("Não encontramos o cadastro profissional vinculado ao seu usuário.");
        }
      } else {
        setProfessionalId("");
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [open, block, initialDate, canChooseProfessional, supabase]);

  if (!open) {
    return null;
  }

  function handleClose() {
    if (loading) {
      return;
    }

    setError("");
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!professionalId) {
      setError("Escolha a profissional.");
      return;
    }

    if (!date) {
      setError("Informe a data.");
      return;
    }

    let startAt: string;
    let endAt: string;

    if (allDay) {
      startAt = `${date}T00:00:00-03:00`;
      endAt = `${addDays(date, 1)}T00:00:00-03:00`;
    } else {
      if (!startTime || !endTime) {
        setError("Informe o horário de início e de fim.");
        return;
      }

      if (endTime <= startTime) {
        setError("O horário de fim precisa ser depois do início.");
        return;
      }

      startAt = `${date}T${startTime}:00-03:00`;
      endAt = `${date}T${endTime}:00-03:00`;
    }

    setLoading(true);

    try {
      const { error: insertError } = await supabase.from("schedule_blocks").insert({
        professional_id: professionalId,
        start_at: new Date(startAt).toISOString(),
        end_at: new Date(endAt).toISOString(),
        reason: reason.trim() || null,
      });

      if (insertError) {
        throw insertError;
      }

      await onChanged();
      onClose();
    } catch (submitError) {
      console.error("Erro ao bloquear horário:", submitError);
      setError("Não foi possível bloquear o horário. Verifique os dados e tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  async function handleRemove() {
    if (!block) {
      return;
    }

    if (!window.confirm("Remover este bloqueio? O horário volta a ficar livre para agendamentos.")) {
      return;
    }

    setError("");
    setLoading(true);

    try {
      const { data, error: deleteError } = await supabase
        .from("schedule_blocks")
        .delete()
        .eq("id", block.id)
        .select("id");

      if (deleteError) {
        throw deleteError;
      }

      if (!data || data.length === 0) {
        setError("Você não tem permissão para remover este bloqueio.");
        return;
      }

      await onChanged();
      onClose();
    } catch (removeError) {
      console.error("Erro ao remover bloqueio:", removeError);
      setError("Não foi possível remover o bloqueio.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[130] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={handleClose}
    >
      <div
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-[1.5rem] bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* HEADER */}
        <div className="flex items-start justify-between gap-4 border-b border-black/10 px-5 py-5 sm:px-6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[#C9A227]">
              Agenda
            </p>
            <h2 className="mt-2 font-serif text-2xl font-semibold text-[#111]">
              {block ? "Horário bloqueado" : "Bloquear horário"}
            </h2>
            <p className="mt-1 text-xs text-black/40">
              {block
                ? "Nenhum agendamento pode ser marcado neste período."
                : "O período fica indisponível para novos agendamentos."}
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            aria-label="Fechar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-black/10 text-black/40 hover:bg-black/[0.03] disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {block ? (
          <div className="space-y-5 p-5 sm:p-6">
            <div className="space-y-3 rounded-2xl bg-[#FAFAF8] p-4 text-sm text-[#111]">
              <InfoLine icon={UserRound} label="Profissional" value={block.professionalName} />
              <InfoLine icon={CalendarDays} label="Período" value={formatPeriod(block.startAt, block.endAt)} />
              {block.reason && <InfoLine icon={Ban} label="Motivo" value={block.reason} />}
            </div>

            {error && <ErrorBox message={error} />}

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={handleClose}
                disabled={loading}
                className="h-12 rounded-xl border border-black/10 px-5 text-sm font-semibold text-black/60 hover:bg-black/[0.03] disabled:opacity-50"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => void handleRemove()}
                disabled={loading}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Remover bloqueio
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="space-y-5 p-5 sm:p-6">
              {canChooseProfessional ? (
                <Field icon={UserRound} label="Profissional" htmlFor="block-professional">
                  <select
                    id="block-professional"
                    value={professionalId}
                    onChange={(event) => setProfessionalId(event.target.value)}
                    required
                    className={inputClass}
                  >
                    <option value="">Selecione</option>
                    {professionals.map((professional) => (
                      <option key={professional.id} value={professional.id}>
                        {professional.display_name}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                professionals[0] && (
                  <p className="rounded-2xl bg-[#FAFAF8] px-4 py-3 text-sm text-[#111]">
                    Bloqueio na agenda de <strong>{professionals[0].display_name}</strong>
                  </p>
                )
              )}

              <Field icon={CalendarDays} label="Data" htmlFor="block-date">
                <input
                  id="block-date"
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  required
                  className={inputClass}
                />
              </Field>

              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-black/10 px-4 py-3 text-sm text-[#111]">
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(event) => setAllDay(event.target.checked)}
                  className="h-4 w-4 accent-[#C9A227]"
                />
                Dia inteiro
              </label>

              {!allDay && (
                <div className="grid grid-cols-2 gap-3">
                  <Field icon={Clock3} label="Início" htmlFor="block-start">
                    <input
                      id="block-start"
                      type="time"
                      value={startTime}
                      onChange={(event) => setStartTime(event.target.value)}
                      required
                      className={inputClass}
                    />
                  </Field>
                  <Field icon={Clock3} label="Fim" htmlFor="block-end">
                    <input
                      id="block-end"
                      type="time"
                      value={endTime}
                      onChange={(event) => setEndTime(event.target.value)}
                      required
                      className={inputClass}
                    />
                  </Field>
                </div>
              )}

              <Field icon={Ban} label="Motivo (opcional)" htmlFor="block-reason">
                <input
                  id="block-reason"
                  type="text"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={120}
                  placeholder="Ex.: Médico, folga, curso"
                  className={inputClass}
                />
              </Field>

              {error && <ErrorBox message={error} />}

              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={loading}
                  className="h-12 rounded-xl border border-black/10 px-5 text-sm font-semibold text-black/60 hover:bg-black/[0.03] disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading || !professionalId}
                  className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#111111] px-5 text-sm font-semibold text-white hover:bg-black disabled:opacity-50"
                >
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
                  Bloquear horário
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* ============================================================
   AUXILIARES
============================================================ */

const inputClass =
  "h-12 w-full rounded-xl border border-black/10 bg-white px-4 text-base text-[#111] outline-none focus:border-[#C9A227] sm:text-sm";

function Field({
  icon: Icon,
  label,
  htmlFor,
  children,
}: {
  icon: ElementType;
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#111]">
        <Icon className="h-4 w-4 text-[#C9A227]" />
        {label}
      </label>
      {children}
    </div>
  );
}

function InfoLine({
  icon: Icon,
  label,
  value,
}: {
  icon: ElementType;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#C9A227]" />
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-black/35">{label}</p>
        <p className="mt-0.5">{value}</p>
      </div>
    </div>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{message}</div>
  );
}

/* "2026-12-23T14:00:00-03:00" ou "2026-12-23" -> ["2026-12-23", "14:00"] */
function splitDateTime(value: string | null): [string, string] {
  if (!value) {
    return ["", ""];
  }

  const [day, rest] = value.split("T");
  return [day ?? "", rest ? rest.slice(0, 5) : ""];
}

function addMinutes(time: string, minutes: number) {
  const [hours, mins] = time.split(":").map(Number);
  const total = Math.min(hours * 60 + mins + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function addDays(day: string, days: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const timeZone = "America/Sao_Paulo";

function formatPeriod(startAt: string, endAt: string) {
  const start = new Date(startAt);
  const end = new Date(endAt);

  const dayFormat = new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
  });
  const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" });

  const durationHours = (end.getTime() - start.getTime()) / 3_600_000;
  const startsAtMidnight = timeFormat.format(start) === "00:00";

  if (startsAtMidnight && durationHours % 24 === 0) {
    const lastDay = new Date(end.getTime() - 1);
    return durationHours === 24
      ? `${dayFormat.format(start)} · dia inteiro`
      : `${dayFormat.format(start)} a ${dayFormat.format(lastDay)} · dias inteiros`;
  }

  if (dayFormat.format(start) === dayFormat.format(end)) {
    return `${dayFormat.format(start)} · ${timeFormat.format(start)} às ${timeFormat.format(end)}`;
  }

  return `${dayFormat.format(start)} ${timeFormat.format(start)} até ${dayFormat.format(end)} ${timeFormat.format(end)}`;
}

/*
 * Mensagem amigável quando o banco recusa um agendamento
 * por cair em período bloqueado (trigger
 * appointments_guard_schedule_block). null = outro erro.
 */
export function getScheduleBlockErrorMessage(error: unknown): string | null {
  const message =
    typeof error === "object" && error !== null && "message" in error
      ? String((error as { message: unknown }).message)
      : "";

  return message.includes("Horário bloqueado")
    ? "Horário bloqueado para essa profissional. Remova o bloqueio ou escolha outro horário."
    : null;
}
