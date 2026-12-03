-- ============================================================
-- BLOQUEIO DE HORÁRIOS DA AGENDA
--
-- Permite bloquear um período da agenda de uma profissional.
-- Bloqueio rígido: nenhum agendamento (criação, edição ou
-- remarcação, por qualquer caminho) pode ocupar um período
-- bloqueado daquela profissional — nem o admin. Para marcar,
-- é preciso remover o bloqueio antes.
--
-- Quem bloqueia/desbloqueia:
--   admin e recepção  -> qualquer profissional
--   profissional      -> só a própria agenda
--
-- Não altera create_appointment, reception_create_appointment,
-- políticas existentes, financeiro nem comissões. Agendamentos
-- que já existem não são modificados.
--
-- Rodar no SQL Editor do Supabase ANTES do deploy do front-end.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Tabela
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.schedule_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    professional_id UUID NOT NULL
        REFERENCES public.professionals (id) ON DELETE CASCADE,
    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,
    reason TEXT,
    created_by UUID DEFAULT auth.uid()
        REFERENCES public.profiles (id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT schedule_blocks_period_valid CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS schedule_blocks_professional_period_idx
    ON public.schedule_blocks (professional_id, start_at, end_at);


-- ------------------------------------------------------------
-- 2. RLS
--
-- Usa os mesmos helpers das políticas de appointments.
-- ------------------------------------------------------------

ALTER TABLE public.schedule_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS schedule_blocks_select ON public.schedule_blocks;
CREATE POLICY schedule_blocks_select ON public.schedule_blocks
    FOR SELECT TO authenticated
    USING (
        private.is_admin()
        OR private.is_reception()
        OR professional_id = private.current_professional_id()
    );

DROP POLICY IF EXISTS schedule_blocks_insert ON public.schedule_blocks;
CREATE POLICY schedule_blocks_insert ON public.schedule_blocks
    FOR INSERT TO authenticated
    WITH CHECK (
        private.is_admin()
        OR private.is_reception()
        OR professional_id = private.current_professional_id()
    );

DROP POLICY IF EXISTS schedule_blocks_update ON public.schedule_blocks;
CREATE POLICY schedule_blocks_update ON public.schedule_blocks
    FOR UPDATE TO authenticated
    USING (
        private.is_admin()
        OR private.is_reception()
        OR professional_id = private.current_professional_id()
    )
    WITH CHECK (
        private.is_admin()
        OR private.is_reception()
        OR professional_id = private.current_professional_id()
    );

DROP POLICY IF EXISTS schedule_blocks_delete ON public.schedule_blocks;
CREATE POLICY schedule_blocks_delete ON public.schedule_blocks
    FOR DELETE TO authenticated
    USING (
        private.is_admin()
        OR private.is_reception()
        OR professional_id = private.current_professional_id()
    );

REVOKE ALL ON public.schedule_blocks FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.schedule_blocks TO authenticated;


-- ------------------------------------------------------------
-- 3. Trava: agendamento não pode ocupar período bloqueado
--
-- SECURITY DEFINER para enxergar todos os bloqueios, mesmo
-- quando quem agenda não teria SELECT neles pelo RLS.
--
-- Não bloqueia:
--   - agendamentos cancelados;
--   - atualizações que não mudam horário, profissional nem
--     reativam um cancelado (ex.: concluir, confirmar, sinal),
--     para não travar agendamentos que já existiam antes do
--     bloqueio.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.guard_appointment_schedule_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
    IF NEW.status = 'canceled' THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE'
       AND NEW.start_at IS NOT DISTINCT FROM OLD.start_at
       AND NEW.end_at IS NOT DISTINCT FROM OLD.end_at
       AND NEW.professional_id IS NOT DISTINCT FROM OLD.professional_id
       AND OLD.status <> 'canceled' THEN
        RETURN NEW;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.schedule_blocks AS b
        WHERE b.professional_id = NEW.professional_id
          AND b.start_at < NEW.end_at
          AND b.end_at > NEW.start_at
    ) THEN
        RAISE EXCEPTION 'Horário bloqueado para essa profissional. Remova o bloqueio ou escolha outro horário.'
            USING ERRCODE = 'P0001';
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.guard_appointment_schedule_block() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS appointments_guard_schedule_block ON public.appointments;

CREATE TRIGGER appointments_guard_schedule_block
    BEFORE INSERT OR UPDATE OF start_at, end_at, professional_id, status
    ON public.appointments
    FOR EACH ROW
    EXECUTE FUNCTION private.guard_appointment_schedule_block();

COMMIT;
