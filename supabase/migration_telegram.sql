-- =============================================================================
-- KPITAL · Migración Incremental: Reemplazar WhatsApp (CallMeBot) por Telegram
-- Ejecuta este script en el SQL Editor de tu proyecto Supabase existente.
-- =============================================================================

-- 1. Asegurar existencia de la tabla configuracion_alertas
CREATE TABLE IF NOT EXISTS public.configuracion_alertas (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Reemplazar la antigua columna de WhatsApp por los toggles de Telegram
ALTER TABLE public.configuracion_alertas
  DROP COLUMN IF EXISTS whatsapp_arqueos_activo;

ALTER TABLE public.configuracion_alertas
  ADD COLUMN IF NOT EXISTS telegram_activo boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notificar_movimientos boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notificar_traslados boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notificar_anulaciones boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS notificar_arqueos boolean NOT NULL DEFAULT true;

-- 3. Asegurar fila singleton (id = 1)
INSERT INTO public.configuracion_alertas (
  id,
  telegram_activo,
  notificar_movimientos,
  notificar_traslados,
  notificar_anulaciones,
  notificar_arqueos
)
VALUES (1, true, true, true, true, true)
ON CONFLICT (id) DO NOTHING;

-- 4. Políticas RLS (ADMIN puede modificar; TECNICO y usuarios activos pueden leer para diagnóstico/servicio)
ALTER TABLE public.configuracion_alertas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "configuracion_alertas_select_auth" ON public.configuracion_alertas;
CREATE POLICY "configuracion_alertas_select_auth"
  ON public.configuracion_alertas FOR SELECT TO authenticated
  USING (public.es_usuario_activo() OR public.es_tecnico() OR public.es_admin());

DROP POLICY IF EXISTS "configuracion_alertas_update_admin" ON public.configuracion_alertas;
CREATE POLICY "configuracion_alertas_update_admin"
  ON public.configuracion_alertas FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

GRANT SELECT, UPDATE ON public.configuracion_alertas TO authenticated;
