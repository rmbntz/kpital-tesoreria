-- =============================================================================
-- KPITAL · Sistema de Tesorería de Caja Única (Esquema Unificado PostgreSQL)
-- Ejecuta este script completo UNA SOLA VEZ en el SQL Editor de un proyecto
-- nuevo de Supabase para crear toda la base de datos, seguridad, Storage y Realtime.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- =============================================================================
-- 1. TIPOS / ENUMERACIONES Y SECUENCIAS
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE public.user_role AS ENUM ('OPERADOR', 'ADMIN', 'TECNICO');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'movement_type') THEN
    CREATE TYPE public.movement_type AS ENUM ('ENTRADA', 'SALIDA', 'AJUSTE_ARQUEO', 'TRASLADO');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'movement_direction') THEN
    CREATE TYPE public.movement_direction AS ENUM ('ENTRADA', 'SALIDA');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'category_type') THEN
    CREATE TYPE public.category_type AS ENUM ('ENTRADA', 'SALIDA');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_method') THEN
    CREATE TYPE public.payment_method AS ENUM ('EFECTIVO_USD', 'EFECTIVO_VES', 'BOVEDA');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'currency_code') THEN
    CREATE TYPE public.currency_code AS ENUM ('USD', 'VES');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'movement_status') THEN
    CREATE TYPE public.movement_status AS ENUM ('ACTIVO', 'ANULADO');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'arqueo_status') THEN
    CREATE TYPE public.arqueo_status AS ENUM ('CUADRADO', 'SOBRANTE', 'FALTANTE', 'MIXTO');
  END IF;
END
$$;

CREATE SEQUENCE IF NOT EXISTS public.movimiento_folio_seq START 1;
CREATE SEQUENCE IF NOT EXISTS public.arqueo_folio_seq START 1;

-- =============================================================================
-- 2. TABLAS NORMALIZADAS (Montos estrictamente en NUMERIC(14, 2))
-- =============================================================================

-- Perfiles vinculados a auth.users con soporte de Propietario inviolable
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (char_length(trim(nombre)) >= 2),
  email text NOT NULL UNIQUE,
  rol public.user_role NOT NULL DEFAULT 'OPERADOR',
  es_propietario boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_profiles_rol_valido CHECK (rol::text IN ('OPERADOR', 'ADMIN', 'TECNICO'))
);

-- Garantiza un único Administrador Principal (Propietario)
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_single_owner
  ON public.profiles (es_propietario)
  WHERE es_propietario = true;

-- Configuración global de caja (singleton id = 1)
CREATE TABLE IF NOT EXISTS public.configuracion (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name text NOT NULL DEFAULT 'Mi Empresa, C.A.',
  cash_register_name text NOT NULL DEFAULT 'Caja Única Principal',
  exchange_rate_ves_per_usd numeric(14, 2) NOT NULL DEFAULT 54.80 CHECK (exchange_rate_ves_per_usd > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.configuracion (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Configuración del sistema (White-Label + permisos de Bóveda)
CREATE TABLE IF NOT EXISTS public.configuracion_sistema (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nombre_negocio text NOT NULL DEFAULT 'KPITAL',
  subtitulo_negocio text NOT NULL DEFAULT 'Tesorería de Caja Única',
  etiqueta_usd text NOT NULL DEFAULT 'Efectivo USD',
  etiqueta_ves text NOT NULL DEFAULT 'Efectivo VES',
  etiqueta_boveda text NOT NULL DEFAULT 'Bóveda',
  boveda_en_arqueo_operador boolean NOT NULL DEFAULT true,
  operador_puede_sacar_boveda boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.configuracion_sistema (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Configuración de alertas por Telegram Bot API
CREATE TABLE IF NOT EXISTS public.configuracion_alertas (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  telegram_activo boolean NOT NULL DEFAULT true,
  notificar_movimientos boolean NOT NULL DEFAULT true,
  notificar_traslados boolean NOT NULL DEFAULT true,
  notificar_anulaciones boolean NOT NULL DEFAULT true,
  notificar_arqueos boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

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

-- Catálogo plano editable de categorías
CREATE TABLE IF NOT EXISTS public.categorias (
  id text PRIMARY KEY,
  nombre text NOT NULL UNIQUE CHECK (char_length(trim(nombre)) >= 2),
  tipo public.category_type,
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.categorias (id, nombre, tipo, activa) VALUES
  ('cat-ventas',        'Ventas',            'ENTRADA', true),
  ('cat-proveedores',   'Proveedores',       'SALIDA',  true),
  ('cat-servicios',     'Servicios',         'SALIDA',  true),
  ('cat-nomina',        'Nómina',            'SALIDA',  true),
  ('cat-gastos-op',     'Gastos Operativos', 'SALIDA',  true),
  ('cat-otros',         'Otros',             NULL,      true),
  ('cat-ajuste-arqueo', 'Ajuste de Arqueo',  NULL,      true),
  ('cat-traslado',      'Canje / Traslado',  NULL,      true)
ON CONFLICT (id) DO NOTHING;

-- Libro mayor inmutable de movimientos
CREATE TABLE IF NOT EXISTS public.movimientos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  folio text NOT NULL UNIQUE DEFAULT ('MOV-' || lpad(nextval('public.movimiento_folio_seq')::text, 5, '0')),
  fecha timestamptz NOT NULL DEFAULT now(),
  tipo public.movement_type NOT NULL,
  direccion public.movement_direction NOT NULL,
  metodo public.payment_method NOT NULL,
  moneda public.currency_code NOT NULL,
  tasa_cambio numeric(14, 2) NOT NULL CHECK (tasa_cambio > 0),
  categoria_id text NOT NULL REFERENCES public.categorias(id),
  categoria_nombre text NOT NULL,
  monto numeric(14, 2) NOT NULL CHECK (monto > 0),
  tercero text NOT NULL CHECK (char_length(trim(tercero)) >= 1),
  referencia text,
  nota text NOT NULL DEFAULT '',
  estado public.movement_status NOT NULL DEFAULT 'ACTIVO',
  motivo_anulacion text,
  anulado_en timestamptz,
  anulado_por uuid REFERENCES public.profiles(id),
  anulado_por_nombre text,
  arqueo_folio text,
  transfer_group_id uuid NULL,
  comprobante_url text NULL,
  usuario_id uuid NOT NULL REFERENCES public.profiles(id),
  usuario_nombre text NOT NULL,
  CONSTRAINT chk_tipo_direccion CHECK (
    (tipo = 'ENTRADA' AND direccion = 'ENTRADA') OR
    (tipo = 'SALIDA' AND direccion = 'SALIDA') OR
    (tipo IN ('AJUSTE_ARQUEO', 'TRASLADO'))
  ),
  CONSTRAINT chk_metodo_moneda CHECK (
    (metodo = 'EFECTIVO_VES' AND moneda = 'VES') OR
    (metodo IN ('EFECTIVO_USD', 'BOVEDA') AND moneda = 'USD')
  ),
  CONSTRAINT chk_anulacion_motivo CHECK (
    estado = 'ACTIVO' OR (motivo_anulacion IS NOT NULL AND char_length(trim(motivo_anulacion)) >= 5)
  )
);

CREATE INDEX IF NOT EXISTS idx_movimientos_fecha ON public.movimientos (fecha DESC);
CREATE INDEX IF NOT EXISTS idx_movimientos_estado_metodo ON public.movimientos (estado, metodo);
CREATE INDEX IF NOT EXISTS idx_movimientos_categoria ON public.movimientos (categoria_id);
CREATE INDEX IF NOT EXISTS idx_movimientos_usuario ON public.movimientos (usuario_id);
CREATE INDEX IF NOT EXISTS idx_movimientos_transfer_group
  ON public.movimientos (transfer_group_id)
  WHERE transfer_group_id IS NOT NULL;

-- Historial inmutable de arqueos de caja ciega
CREATE TABLE IF NOT EXISTS public.arqueos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  folio text NOT NULL UNIQUE DEFAULT ('ARQ-' || lpad(nextval('public.arqueo_folio_seq')::text, 5, '0')),
  fecha timestamptz NOT NULL DEFAULT now(),
  usuario_id uuid NOT NULL REFERENCES public.profiles(id),
  usuario_nombre text NOT NULL,
  tasa_cambio numeric(14, 2) NOT NULL CHECK (tasa_cambio > 0),
  total_esperado jsonb NOT NULL,
  total_contado jsonb NOT NULL,
  desglose_billetes jsonb NOT NULL DEFAULT '{}'::jsonb,
  diferencias jsonb NOT NULL,
  total_esperado_usd numeric(14, 2) NOT NULL,
  total_contado_usd numeric(14, 2) NOT NULL,
  total_diferencia_usd numeric(14, 2) NOT NULL,
  estado_general public.arqueo_status NOT NULL,
  ajustes_count integer NOT NULL DEFAULT 0 CHECK (ajustes_count >= 0),
  observaciones text NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_arqueos_fecha ON public.arqueos (fecha DESC);
CREATE INDEX IF NOT EXISTS idx_arqueos_usuario ON public.arqueos (usuario_id);

-- Historial de tasas de cambio (manuales y BCV)
CREATE TABLE IF NOT EXISTS public.tasas_cambio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha timestamptz NOT NULL DEFAULT now(),
  tasa numeric(14, 4) NOT NULL CHECK (tasa > 0),
  fuente text NOT NULL DEFAULT 'MANUAL',
  usuario_id uuid REFERENCES public.profiles(id),
  usuario_nombre text
);

CREATE INDEX IF NOT EXISTS idx_tasas_cambio_fecha ON public.tasas_cambio (fecha DESC);

-- Bitácora técnica de diagnóstico (accesible a ADMIN y TECNICO)
CREATE TABLE IF NOT EXISTS public.system_health_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha timestamptz NOT NULL DEFAULT now(),
  origen text NOT NULL,
  nivel text NOT NULL CHECK (nivel IN ('INFO', 'WARN', 'ERROR')),
  mensaje text NOT NULL,
  detalles jsonb NOT NULL DEFAULT '{}'::jsonb,
  usuario_id uuid REFERENCES public.profiles(id),
  usuario_nombre text
);

CREATE INDEX IF NOT EXISTS idx_health_logs_fecha ON public.system_health_logs (fecha DESC);

-- =============================================================================
-- 3. FUNCIONES DE SEGURIDAD Y TRIGGERS DE INMUTABILIDAD / JERARQUÍA
-- =============================================================================

CREATE OR REPLACE FUNCTION public.es_usuario_activo()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND activo = true
  );
$$;

CREATE OR REPLACE FUNCTION public.es_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND rol = 'ADMIN' AND activo = true
  );
$$;

CREATE OR REPLACE FUNCTION public.es_propietario()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND rol = 'ADMIN' AND es_propietario = true AND activo = true
  );
$$;

CREATE OR REPLACE FUNCTION public.es_tecnico()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND rol = 'TECNICO' AND activo = true
  );
$$;

-- Crear perfil automáticamente al registrarse un usuario en auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nombre text;
BEGIN
  v_nombre := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'nombre'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'usuario@ejemplo.com'), '@', 1)
  );

  INSERT INTO public.profiles (id, nombre, email, rol, es_propietario, activo)
  VALUES (NEW.id, v_nombre, COALESCE(NEW.email, ''), 'OPERADOR', false, true)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Protección inviolable del Administrador Principal y jerarquía de roles
CREATE OR REPLACE FUNCTION public.proteger_propietario_y_jerarquia()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role text := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller_id uuid := auth.uid();
  v_caller_is_owner boolean := false;
BEGIN
  IF v_jwt_role = 'service_role' OR v_caller_id IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'UPDATE' AND (NEW.es_propietario IS DISTINCT FROM OLD.es_propietario) THEN
    RAISE EXCEPTION 'Operación prohibida: el campo es_propietario no puede modificarse desde la aplicación.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.es_propietario = true THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Operación prohibida: el Administrador Principal (Propietario) no puede eliminarse.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.rol IS DISTINCT FROM OLD.rol OR NEW.activo = false THEN
      RAISE EXCEPTION 'Operación prohibida: el rol y estado del Administrador Principal (Propietario) son inviolables.'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Operación prohibida: desactiva la cuenta en lugar de eliminarla.'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.id = v_caller_id THEN
    IF NEW.rol IS DISTINCT FROM OLD.rol THEN
      RAISE EXCEPTION 'Operación prohibida: no puedes modificar tu propio rol.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.activo = false THEN
      RAISE EXCEPTION 'Operación prohibida: no puedes desactivar tu propia cuenta.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT (rol = 'ADMIN' AND es_propietario = true AND activo = true)
  INTO v_caller_is_owner
  FROM public.profiles
  WHERE id = v_caller_id;

  IF NOT COALESCE(v_caller_is_owner, false) THEN
    IF OLD.rol IN ('ADMIN', 'TECNICO') THEN
      RAISE EXCEPTION 'Solo el Administrador Principal (Propietario) puede modificar cuentas ADMIN o TECNICO.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.rol IN ('ADMIN', 'TECNICO') AND (NEW.rol IS DISTINCT FROM OLD.rol) THEN
      RAISE EXCEPTION 'Solo el Administrador Principal (Propietario) puede asignar los roles ADMIN o TECNICO.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_propietario_y_jerarquia ON public.profiles;
CREATE TRIGGER trg_proteger_propietario_y_jerarquia
  BEFORE UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.proteger_propietario_y_jerarquia();

-- Bloquear DELETE físico en tablas auditables
CREATE OR REPLACE FUNCTION public.prevent_physical_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Operación prohibida por inmutabilidad contable: no se permite DELETE en "%".', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_no_delete_movimientos ON public.movimientos;
CREATE TRIGGER trg_no_delete_movimientos
  BEFORE DELETE ON public.movimientos
  FOR EACH ROW EXECUTE FUNCTION public.prevent_physical_delete();

DROP TRIGGER IF EXISTS trg_no_delete_arqueos ON public.arqueos;
CREATE TRIGGER trg_no_delete_arqueos
  BEFORE DELETE ON public.arqueos
  FOR EACH ROW EXECUTE FUNCTION public.prevent_physical_delete();

DROP TRIGGER IF EXISTS trg_no_delete_categorias ON public.categorias;
CREATE TRIGGER trg_no_delete_categorias
  BEFORE DELETE ON public.categorias
  FOR EACH ROW EXECUTE FUNCTION public.prevent_physical_delete();

-- Inmutabilidad de UPDATE en movimientos (solo permite ACTIVO -> ANULADO)
CREATE OR REPLACE FUNCTION public.enforce_movimiento_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.estado = 'ANULADO' THEN
    RAISE EXCEPTION 'El movimiento % ya está ANULADO y no puede modificarse.', OLD.folio;
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.folio <> OLD.folio
     OR NEW.fecha <> OLD.fecha
     OR NEW.tipo <> OLD.tipo
     OR NEW.direccion <> OLD.direccion
     OR NEW.metodo <> OLD.metodo
     OR NEW.moneda <> OLD.moneda
     OR NEW.tasa_cambio <> OLD.tasa_cambio
     OR NEW.categoria_id <> OLD.categoria_id
     OR NEW.categoria_nombre <> OLD.categoria_nombre
     OR NEW.monto <> OLD.monto
     OR NEW.tercero <> OLD.tercero
     OR COALESCE(NEW.referencia, '') <> COALESCE(OLD.referencia, '')
     OR NEW.nota <> OLD.nota
     OR NEW.usuario_id <> OLD.usuario_id
     OR COALESCE(NEW.arqueo_folio, '') <> COALESCE(OLD.arqueo_folio, '')
     OR COALESCE(NEW.transfer_group_id::text, '') <> COALESCE(OLD.transfer_group_id::text, '')
     OR COALESCE(NEW.comprobante_url, '') <> COALESCE(OLD.comprobante_url, '') THEN
    RAISE EXCEPTION 'Los datos contables de un movimiento son inmutables. Solo se permite anularlo cambiando estado a ANULADO.';
  END IF;

  IF NEW.estado <> 'ANULADO' THEN
    RAISE EXCEPTION 'Transición de estado inválida.';
  END IF;

  IF NEW.motivo_anulacion IS NULL OR char_length(trim(NEW.motivo_anulacion)) < 5 THEN
    RAISE EXCEPTION 'El motivo de anulación es obligatorio (mínimo 5 caracteres).';
  END IF;

  NEW.anulado_en := COALESCE(NEW.anulado_en, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_update_movimientos ON public.movimientos;
CREATE TRIGGER trg_immutable_update_movimientos
  BEFORE UPDATE ON public.movimientos
  FOR EACH ROW EXECUTE FUNCTION public.enforce_movimiento_immutability();

-- Bloquear UPDATE en arqueos
CREATE OR REPLACE FUNCTION public.prevent_arqueo_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Los registros de arqueo son inmutables y no pueden modificarse.'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_no_update_arqueos ON public.arqueos;
CREATE TRIGGER trg_no_update_arqueos
  BEFORE UPDATE ON public.arqueos
  FOR EACH ROW EXECUTE FUNCTION public.prevent_arqueo_update();

-- =============================================================================
-- 4. FUNCIONES RPC (Transacciones ACID + Autorización en Servidor)
-- =============================================================================

-- Resumen de caja en tiempo real (SOLO ADMIN; excluye TRASLADO del flujo diario)
CREATE OR REPLACE FUNCTION public.obtener_resumen_caja()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rate numeric(14, 2);
  v_today_in_usd numeric(14, 2) := 0;
  v_today_out_usd numeric(14, 2) := 0;
  v_total_usd numeric(14, 2) := 0;
  v_active_count integer := 0;
  v_voided_count integer := 0;
  v_today_count integer := 0;
  v_breakdown jsonb := '{}'::jsonb;
  v_method public.payment_method;
  v_currency public.currency_code;
  v_native_bal numeric(14, 2);
  v_bal_usd numeric(14, 2);
  v_today_in_native numeric(14, 2);
  v_today_out_native numeric(14, 2);
  v_method_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede consultar el saldo en tiempo real.'
      USING ERRCODE = '42501';
  END IF;

  SELECT exchange_rate_ves_per_usd INTO v_rate FROM public.configuracion WHERE id = 1;
  v_rate := COALESCE(v_rate, 54.80);

  SELECT
    count(*) FILTER (WHERE estado = 'ACTIVO'),
    count(*) FILTER (WHERE estado = 'ANULADO'),
    count(*) FILTER (WHERE estado = 'ACTIVO' AND fecha::date = CURRENT_DATE AND tipo <> 'TRASLADO')
  INTO v_active_count, v_voided_count, v_today_count
  FROM public.movimientos;

  FOREACH v_method IN ARRAY ARRAY['EFECTIVO_USD'::public.payment_method, 'EFECTIVO_VES'::public.payment_method, 'BOVEDA'::public.payment_method]
  LOOP
    v_currency := CASE WHEN v_method = 'EFECTIVO_VES' THEN 'VES'::public.currency_code ELSE 'USD'::public.currency_code END;

    SELECT
      COALESCE(SUM(CASE WHEN direccion = 'ENTRADA' THEN monto ELSE -monto END), 0),
      COALESCE(SUM(CASE WHEN fecha::date = CURRENT_DATE AND tipo <> 'TRASLADO' AND direccion = 'ENTRADA' THEN monto ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN fecha::date = CURRENT_DATE AND tipo <> 'TRASLADO' AND direccion = 'SALIDA' THEN monto ELSE 0 END), 0),
      count(*)
    INTO v_native_bal, v_today_in_native, v_today_out_native, v_method_count
    FROM public.movimientos
    WHERE estado = 'ACTIVO' AND metodo = v_method;

    v_native_bal := round(v_native_bal, 2);
    v_today_in_native := round(v_today_in_native, 2);
    v_today_out_native := round(v_today_out_native, 2);
    v_bal_usd := CASE WHEN v_currency = 'USD' THEN v_native_bal ELSE round(v_native_bal / v_rate, 2) END;
    v_total_usd := round(v_total_usd + v_bal_usd, 2);

    IF v_currency = 'USD' THEN
      v_today_in_usd := round(v_today_in_usd + v_today_in_native, 2);
      v_today_out_usd := round(v_today_out_usd + v_today_out_native, 2);
    ELSE
      v_today_in_usd := round(v_today_in_usd + round(v_today_in_native / v_rate, 2), 2);
      v_today_out_usd := round(v_today_out_usd + round(v_today_out_native / v_rate, 2), 2);
    END IF;

    v_breakdown := jsonb_set(
      v_breakdown,
      ARRAY[v_method::text],
      jsonb_build_object(
        'method', v_method, 'currency', v_currency,
        'nativeBalance', v_native_bal, 'balanceInUsd', v_bal_usd,
        'todayInflowsNative', v_today_in_native, 'todayOutflowsNative', v_today_out_native,
        'activeCount', v_method_count
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'totalAvailableUsd', v_total_usd,
    'todayInflowsUsd', v_today_in_usd,
    'todayOutflowsUsd', v_today_out_usd,
    'todayNetUsd', round(v_today_in_usd - v_today_out_usd, 2),
    'breakdown', v_breakdown,
    'exchangeRateVesPerUsd', v_rate,
    'totalActiveMovements', v_active_count,
    'totalVoidedMovements', v_voided_count,
    'todayMovementsCount', v_today_count,
    'lastUpdatedAt', now()
  );
END;
$$;

-- Anular movimiento (SOLO ADMIN)
CREATE OR REPLACE FUNCTION public.anular_movimiento(p_movimiento_id uuid, p_motivo text)
RETURNS public.movimientos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
  v_updated public.movimientos;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF v_profile.id IS NULL OR v_profile.activo = false OR v_profile.rol <> 'ADMIN' THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede anular movimientos.'
      USING ERRCODE = '42501';
  END IF;

  IF p_motivo IS NULL OR char_length(trim(p_motivo)) < 5 THEN
    RAISE EXCEPTION 'El motivo de anulación es obligatorio (mínimo 5 caracteres).';
  END IF;

  UPDATE public.movimientos
  SET
    estado = 'ANULADO',
    motivo_anulacion = trim(p_motivo),
    anulado_en = now(),
    anulado_por = v_profile.id,
    anulado_por_nombre = v_profile.nombre
  WHERE id = p_movimiento_id
  RETURNING * INTO v_updated;

  IF v_updated.id IS NULL THEN
    RAISE EXCEPTION 'No se encontró el movimiento solicitado.';
  END IF;

  RETURN v_updated;
END;
$$;

-- Canje / Traslado ACID entre métodos (bloqueado para TECNICO)
CREATE OR REPLACE FUNCTION public.registrar_traslado(
  p_metodo_origen public.payment_method,
  p_monto_origen numeric,
  p_metodo_destino public.payment_method,
  p_monto_destino numeric,
  p_tasa numeric,
  p_nota text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
  v_group_id uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_moneda_origen public.currency_code;
  v_moneda_destino public.currency_code;
  v_monto_origen numeric(14, 2) := round(COALESCE(p_monto_origen, 0), 2);
  v_monto_destino numeric(14, 2) := round(COALESCE(p_monto_destino, 0), 2);
  v_tasa numeric(14, 2) := round(COALESCE(p_tasa, 0), 2);
  v_nota_base text;
  v_ref text;
  v_salida public.movimientos;
  v_entrada public.movimientos;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF v_profile.id IS NULL OR v_profile.activo = false THEN
    RAISE EXCEPTION 'Cuenta desactivada o perfil no encontrado.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.rol = 'TECNICO' THEN
    RAISE EXCEPTION 'Permiso denegado: el rol TECNICO no puede registrar traslados reales.'
      USING ERRCODE = '42501';
  END IF;
  IF p_metodo_origen = p_metodo_destino THEN
    RAISE EXCEPTION 'El método de origen y el de destino deben ser diferentes.';
  END IF;
  IF v_profile.rol = 'OPERADOR' AND p_metodo_origen = 'BOVEDA'
     AND NOT COALESCE((SELECT operador_puede_sacar_boveda FROM public.configuracion_sistema WHERE id = 1), true) THEN
    RAISE EXCEPTION 'Permiso denegado: el administrador desactivó las salidas de Bóveda para operadores.'
      USING ERRCODE = '42501';
  END IF;
  IF v_monto_origen <= 0 OR v_monto_destino <= 0 OR v_tasa <= 0 THEN
    RAISE EXCEPTION 'Montos y tasa deben ser mayores a 0.';
  END IF;

  PERFORM pg_advisory_xact_lock(77202602);

  v_moneda_origen := CASE WHEN p_metodo_origen = 'EFECTIVO_VES' THEN 'VES'::public.currency_code ELSE 'USD'::public.currency_code END;
  v_moneda_destino := CASE WHEN p_metodo_destino = 'EFECTIVO_VES' THEN 'VES'::public.currency_code ELSE 'USD'::public.currency_code END;
  v_ref := 'TR-' || upper(substr(replace(v_group_id::text, '-', ''), 1, 8));
  v_nota_base := COALESCE(
    NULLIF(trim(p_nota), ''),
    'Canje / Traslado interno de ' || p_metodo_origen::text || ' a ' || p_metodo_destino::text
  );

  INSERT INTO public.movimientos (
    fecha, tipo, direccion, metodo, moneda, tasa_cambio,
    categoria_id, categoria_nombre, monto, tercero, referencia, nota,
    estado, transfer_group_id, usuario_id, usuario_nombre
  )
  VALUES (
    v_now, 'TRASLADO', 'SALIDA', p_metodo_origen, v_moneda_origen, v_tasa,
    'cat-traslado', 'Canje / Traslado', v_monto_origen,
    'Traslado interno → ' || p_metodo_destino::text,
    v_ref, v_nota_base, 'ACTIVO', v_group_id, v_profile.id, v_profile.nombre
  )
  RETURNING * INTO v_salida;

  INSERT INTO public.movimientos (
    fecha, tipo, direccion, metodo, moneda, tasa_cambio,
    categoria_id, categoria_nombre, monto, tercero, referencia, nota,
    estado, transfer_group_id, usuario_id, usuario_nombre
  )
  VALUES (
    v_now, 'TRASLADO', 'ENTRADA', p_metodo_destino, v_moneda_destino, v_tasa,
    'cat-traslado', 'Canje / Traslado', v_monto_destino,
    'Traslado interno ← ' || p_metodo_origen::text,
    v_ref, v_nota_base, 'ACTIVO', v_group_id, v_profile.id, v_profile.nombre
  )
  RETURNING * INTO v_entrada;

  RETURN jsonb_build_object(
    'transferGroupId', v_group_id,
    'reference', v_ref,
    'salida', to_jsonb(v_salida),
    'entrada', to_jsonb(v_entrada)
  );
END;
$$;

-- Arqueo Ciego ACID con ajuste automático AJUSTE_ARQUEO (bloqueado para TECNICO)
CREATE OR REPLACE FUNCTION public.registrar_arqueo(
  p_metodos jsonb,
  p_observaciones text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
  v_rate numeric(14, 2);
  v_folio text;
  v_now timestamptz := now();
  v_arqueo_id uuid;
  v_item jsonb;
  v_method public.payment_method;
  v_currency public.currency_code;
  v_counted numeric(14, 2);
  v_expected numeric(14, 2);
  v_diff numeric(14, 2);
  v_expected_usd numeric(14, 2);
  v_counted_usd numeric(14, 2);
  v_diff_usd numeric(14, 2);
  v_status text;
  v_has_faltante boolean := false;
  v_has_sobrante boolean := false;
  v_overall_status public.arqueo_status;
  v_total_expected_usd numeric(14, 2) := 0;
  v_total_counted_usd numeric(14, 2) := 0;
  v_total_diff_usd numeric(14, 2) := 0;
  v_expected_map jsonb := '{}'::jsonb;
  v_counted_map jsonb := '{}'::jsonb;
  v_diff_map jsonb := '{}'::jsonb;
  v_billetes_map jsonb := '{}'::jsonb;
  v_methods_result jsonb := '[]'::jsonb;
  v_adj_count integer := 0;
  v_adj_id uuid;
  v_adj_folio text;
  v_cat_nombre text;
  v_loose numeric(14, 2);
  v_ref text;
  v_denoms jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF v_profile.id IS NULL OR v_profile.activo = false THEN
    RAISE EXCEPTION 'Cuenta desactivada o perfil no encontrado.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.rol = 'TECNICO' THEN
    RAISE EXCEPTION 'Permiso denegado: el rol TECNICO no puede registrar arqueos reales.'
      USING ERRCODE = '42501';
  END IF;
  IF p_metodos IS NULL OR jsonb_typeof(p_metodos) <> 'array' THEN
    RAISE EXCEPTION 'Debes enviar un arreglo JSON con el conteo de métodos.';
  END IF;

  PERFORM pg_advisory_xact_lock(77202601);

  SELECT exchange_rate_ves_per_usd INTO v_rate FROM public.configuracion WHERE id = 1;
  v_rate := COALESCE(v_rate, 54.80);

  SELECT nombre INTO v_cat_nombre FROM public.categorias WHERE id = 'cat-ajuste-arqueo';
  v_cat_nombre := COALESCE(v_cat_nombre, 'Ajuste de Arqueo');

  v_folio := 'ARQ-' || lpad(nextval('public.arqueo_folio_seq')::text, 5, '0');

  FOR v_method IN SELECT unnest(
    CASE
      WHEN v_profile.rol = 'OPERADOR'
           AND NOT COALESCE((SELECT boveda_en_arqueo_operador FROM public.configuracion_sistema WHERE id = 1), true)
      THEN ARRAY['EFECTIVO_USD'::public.payment_method, 'EFECTIVO_VES'::public.payment_method]
      ELSE ARRAY['EFECTIVO_USD'::public.payment_method, 'EFECTIVO_VES'::public.payment_method, 'BOVEDA'::public.payment_method]
    END
  )
  LOOP
    SELECT elem INTO v_item
    FROM jsonb_array_elements(p_metodos) AS elem
    WHERE elem ->> 'method' = v_method::text
    LIMIT 1;

    IF v_item IS NULL THEN
      RAISE EXCEPTION 'Falta el conteo para el método %.', v_method;
    END IF;

    v_currency := CASE WHEN v_method = 'EFECTIVO_VES' THEN 'VES'::public.currency_code ELSE 'USD'::public.currency_code END;
    v_counted := round(COALESCE((v_item ->> 'countedAmount')::numeric, 0), 2);
    IF v_counted < 0 THEN
      RAISE EXCEPTION 'El monto contado para % no puede ser negativo.', v_method;
    END IF;

    v_loose := round(COALESCE((v_item ->> 'looseAmount')::numeric, 0), 2);
    v_ref := NULLIF(trim(COALESCE(v_item ->> 'reference', '')), '');
    v_denoms := COALESCE(v_item -> 'denominations', '[]'::jsonb);

    SELECT round(COALESCE(SUM(CASE WHEN direccion = 'ENTRADA' THEN monto ELSE -monto END), 0), 2)
    INTO v_expected
    FROM public.movimientos
    WHERE estado = 'ACTIVO' AND metodo = v_method;

    v_diff := round(v_counted - v_expected, 2);
    IF abs(v_diff) < 0.01 THEN v_diff := 0; END IF;

    IF v_diff = 0 THEN
      v_status := 'CUADRADO';
    ELSIF v_diff > 0 THEN
      v_status := 'SOBRANTE';
      v_has_sobrante := true;
    ELSE
      v_status := 'FALTANTE';
      v_has_faltante := true;
    END IF;

    v_expected_usd := CASE WHEN v_currency = 'USD' THEN v_expected ELSE round(v_expected / v_rate, 2) END;
    v_counted_usd := CASE WHEN v_currency = 'USD' THEN v_counted ELSE round(v_counted / v_rate, 2) END;
    v_diff_usd := round(v_counted_usd - v_expected_usd, 2);
    IF abs(v_diff_usd) < 0.01 THEN v_diff_usd := 0; END IF;

    v_total_expected_usd := round(v_total_expected_usd + v_expected_usd, 2);
    v_total_counted_usd := round(v_total_counted_usd + v_counted_usd, 2);

    v_expected_map := jsonb_set(v_expected_map, ARRAY[v_method::text], to_jsonb(v_expected));
    v_counted_map := jsonb_set(v_counted_map, ARRAY[v_method::text], to_jsonb(v_counted));
    v_diff_map := jsonb_set(v_diff_map, ARRAY[v_method::text], to_jsonb(v_diff));
    v_billetes_map := jsonb_set(
      v_billetes_map,
      ARRAY[v_method::text],
      jsonb_build_object('denominations', v_denoms, 'looseAmount', v_loose, 'reference', v_ref)
    );

    v_adj_id := NULL;
    v_adj_folio := NULL;

    IF v_diff <> 0 THEN
      v_adj_count := v_adj_count + 1;
      INSERT INTO public.movimientos (
        fecha, tipo, direccion, metodo, moneda, tasa_cambio,
        categoria_id, categoria_nombre, monto, tercero, referencia, nota,
        estado, arqueo_folio, usuario_id, usuario_nombre
      )
      VALUES (
        v_now, 'AJUSTE_ARQUEO',
        CASE WHEN v_diff > 0 THEN 'ENTRADA'::public.movement_direction ELSE 'SALIDA'::public.movement_direction END,
        v_method, v_currency, v_rate, 'cat-ajuste-arqueo', v_cat_nombre, abs(v_diff),
        'Arqueo Ciego (' || v_profile.nombre || ')', v_folio,
        (CASE WHEN v_diff > 0 THEN 'Sobrante' ELSE 'Faltante' END) ||
          ' detectado en ' || v_folio || ' (' || v_method::text || ') · Sistema: ' ||
          v_expected::text || ' vs Contado: ' || v_counted::text,
        'ACTIVO', v_folio, v_profile.id, v_profile.nombre
      )
      RETURNING id, folio INTO v_adj_id, v_adj_folio;
    END IF;

    v_methods_result := v_methods_result || jsonb_build_array(
      jsonb_build_object(
        'method', v_method, 'currency', v_currency,
        'expectedAmount', v_expected, 'countedAmount', v_counted, 'difference', v_diff,
        'expectedUsd', v_expected_usd, 'countedUsd', v_counted_usd, 'differenceUsd', v_diff_usd,
        'status', v_status, 'denominations', v_denoms, 'looseAmount', v_loose,
        'reference', v_ref, 'adjustmentMovementId', v_adj_id, 'adjustmentMovementFolio', v_adj_folio
      )
    );
  END LOOP;

  v_total_diff_usd := round(v_total_counted_usd - v_total_expected_usd, 2);
  IF abs(v_total_diff_usd) < 0.01 THEN v_total_diff_usd := 0; END IF;

  IF v_has_faltante AND v_has_sobrante THEN v_overall_status := 'MIXTO';
  ELSIF v_has_faltante THEN v_overall_status := 'FALTANTE';
  ELSIF v_has_sobrante THEN v_overall_status := 'SOBRANTE';
  ELSE v_overall_status := 'CUADRADO';
  END IF;

  INSERT INTO public.arqueos (
    folio, fecha, usuario_id, usuario_nombre, tasa_cambio,
    total_esperado, total_contado, desglose_billetes, diferencias,
    total_esperado_usd, total_contado_usd, total_diferencia_usd,
    estado_general, ajustes_count, observaciones
  )
  VALUES (
    v_folio, v_now, v_profile.id, v_profile.nombre, v_rate,
    v_expected_map, v_counted_map, v_billetes_map, v_diff_map,
    v_total_expected_usd, v_total_counted_usd, v_total_diff_usd,
    v_overall_status, v_adj_count,
    COALESCE(NULLIF(trim(p_observaciones), ''), 'Arqueo ciego de caja única')
  )
  RETURNING id INTO v_arqueo_id;

  RETURN jsonb_build_object(
    'id', v_arqueo_id, 'folio', v_folio, 'createdAt', v_now, 'createdBy', v_profile.nombre,
    'exchangeRateVesPerUsd', v_rate, 'methods', v_methods_result,
    'totalExpectedUsd', v_total_expected_usd, 'totalCountedUsd', v_total_counted_usd,
    'totalDifferenceUsd', v_total_diff_usd, 'overallStatus', v_overall_status,
    'note', COALESCE(NULLIF(trim(p_observaciones), ''), 'Arqueo ciego de caja única'),
    'adjustmentsCount', v_adj_count
  );
END;
$$;

-- Gestión de usuarios respetando jerarquía (ADMIN normal solo gestiona OPERADOR)
CREATE OR REPLACE FUNCTION public.crear_usuario_admin(
  p_nombre text,
  p_email text,
  p_password text,
  p_rol public.user_role DEFAULT 'OPERADOR'
)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_user_id uuid := gen_random_uuid();
  v_email text := lower(trim(COALESCE(p_email, '')));
  v_nombre text := trim(COALESCE(p_nombre, ''));
  v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede crear usuarios.' USING ERRCODE = '42501';
  END IF;
  IF p_rol IN ('ADMIN', 'TECNICO') AND NOT public.es_propietario() THEN
    RAISE EXCEPTION 'Solo el Administrador Principal (Propietario) puede crear usuarios ADMIN o TECNICO.'
      USING ERRCODE = '42501';
  END IF;
  IF char_length(v_nombre) < 2 THEN
    RAISE EXCEPTION 'El nombre debe tener al menos 2 caracteres.';
  END IF;
  IF v_email = '' OR v_email NOT LIKE '%_@_%._%' THEN
    RAISE EXCEPTION 'Ingresa un correo electrónico válido.';
  END IF;
  IF p_password IS NULL OR char_length(p_password) < 6 THEN
    RAISE EXCEPTION 'La contraseña debe tener al menos 6 caracteres.';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Ya existe un usuario registrado con el correo %.', v_email;
  END IF;

  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, confirmation_token, recovery_token,
    email_change_token_new, email_change, raw_app_meta_data,
    raw_user_meta_data, created_at, updated_at
  )
  VALUES (
    '00000000-0000-0000-0000-000000000000', v_user_id, 'authenticated', 'authenticated',
    v_email, crypt(p_password, gen_salt('bf')), now(), '', '', '', '',
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('nombre', v_nombre), now(), now()
  );

  INSERT INTO auth.identities (
    id, user_id, identity_data, provider, provider_id,
    last_sign_in_at, created_at, updated_at
  )
  VALUES (
    gen_random_uuid(), v_user_id,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email', v_user_id::text, now(), now(), now()
  );

  INSERT INTO public.profiles (id, nombre, email, rol, es_propietario, activo, created_at, updated_at)
  VALUES (v_user_id, v_nombre, v_email, p_rol, false, true, now(), now())
  ON CONFLICT (id) DO UPDATE
    SET nombre = EXCLUDED.nombre, email = EXCLUDED.email, rol = EXCLUDED.rol, activo = true, updated_at = now()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.actualizar_rol_usuario(p_user_id uuid, p_rol public.user_role)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede cambiar roles.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
  SET rol = p_rol, updated_at = now()
  WHERE id = p_user_id
  RETURNING * INTO v_profile;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'No se encontró el usuario.';
  END IF;
  RETURN v_profile;
END;
$$;

CREATE OR REPLACE FUNCTION public.actualizar_estado_usuario(p_user_id uuid, p_activo boolean)
RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede activar o desactivar usuarios.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles
  SET activo = p_activo, updated_at = now()
  WHERE id = p_user_id
  RETURNING * INTO v_profile;

  IF v_profile.id IS NULL THEN
    RAISE EXCEPTION 'No se encontró el usuario.';
  END IF;
  RETURN v_profile;
END;
$$;

-- =============================================================================
-- 5. ROW LEVEL SECURITY (RLS) — AISLAMIENTO POR ROL
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion_sistema ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion_alertas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arqueos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasas_cambio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_health_logs ENABLE ROW LEVEL SECURITY;

-- PROFILES
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.es_admin());

DROP POLICY IF EXISTS "profiles_update_admin" ON public.profiles;
CREATE POLICY "profiles_update_admin"
  ON public.profiles FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- CONFIGURACION
DROP POLICY IF EXISTS "configuracion_select_auth" ON public.configuracion;
CREATE POLICY "configuracion_select_auth"
  ON public.configuracion FOR SELECT TO authenticated
  USING (public.es_usuario_activo());

DROP POLICY IF EXISTS "configuracion_update_admin" ON public.configuracion;
CREATE POLICY "configuracion_update_admin"
  ON public.configuracion FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- CONFIGURACION_SISTEMA
DROP POLICY IF EXISTS "configuracion_sistema_select_auth" ON public.configuracion_sistema;
CREATE POLICY "configuracion_sistema_select_auth"
  ON public.configuracion_sistema FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "configuracion_sistema_update_admin" ON public.configuracion_sistema;
CREATE POLICY "configuracion_sistema_update_admin"
  ON public.configuracion_sistema FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- CONFIGURACION_ALERTAS
DROP POLICY IF EXISTS "configuracion_alertas_select_auth" ON public.configuracion_alertas;
CREATE POLICY "configuracion_alertas_select_auth"
  ON public.configuracion_alertas FOR SELECT TO authenticated
  USING (public.es_usuario_activo() OR public.es_tecnico() OR public.es_admin());

DROP POLICY IF EXISTS "configuracion_alertas_update_admin" ON public.configuracion_alertas;
CREATE POLICY "configuracion_alertas_update_admin"
  ON public.configuracion_alertas FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- CATEGORIAS
DROP POLICY IF EXISTS "categorias_select_auth" ON public.categorias;
CREATE POLICY "categorias_select_auth"
  ON public.categorias FOR SELECT TO authenticated
  USING ((activa = true AND public.es_usuario_activo()) OR public.es_admin());

DROP POLICY IF EXISTS "categorias_insert_admin" ON public.categorias;
CREATE POLICY "categorias_insert_admin"
  ON public.categorias FOR INSERT TO authenticated
  WITH CHECK (public.es_admin());

DROP POLICY IF EXISTS "categorias_update_admin" ON public.categorias;
CREATE POLICY "categorias_update_admin"
  ON public.categorias FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- MOVIMIENTOS (TECNICO totalmente denegado)
DROP POLICY IF EXISTS "movimientos_select_role" ON public.movimientos;
CREATE POLICY "movimientos_select_role"
  ON public.movimientos FOR SELECT TO authenticated
  USING (
    public.es_admin()
    OR (
      public.es_usuario_activo()
      AND NOT public.es_tecnico()
      AND usuario_id = auth.uid()
      AND fecha::date = CURRENT_DATE
    )
  );

DROP POLICY IF EXISTS "movimientos_insert_auth" ON public.movimientos;
CREATE POLICY "movimientos_insert_auth"
  ON public.movimientos FOR INSERT TO authenticated
  WITH CHECK (
    public.es_usuario_activo()
    AND NOT public.es_tecnico()
    AND usuario_id = auth.uid()
    AND estado = 'ACTIVO'
    AND tipo IN ('ENTRADA', 'SALIDA')
    AND (
      public.es_admin()
      OR metodo <> 'BOVEDA'
      OR tipo <> 'SALIDA'
      OR COALESCE((SELECT operador_puede_sacar_boveda FROM public.configuracion_sistema WHERE id = 1), true)
    )
  );

DROP POLICY IF EXISTS "movimientos_update_admin" ON public.movimientos;
CREATE POLICY "movimientos_update_admin"
  ON public.movimientos FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- ARQUEOS (Solo ADMIN)
DROP POLICY IF EXISTS "arqueos_select_admin" ON public.arqueos;
CREATE POLICY "arqueos_select_admin"
  ON public.arqueos FOR SELECT TO authenticated
  USING (public.es_admin());

-- TASAS_CAMBIO (TECNICO denegado)
DROP POLICY IF EXISTS "tasas_cambio_select_auth" ON public.tasas_cambio;
CREATE POLICY "tasas_cambio_select_auth"
  ON public.tasas_cambio FOR SELECT TO authenticated
  USING (public.es_usuario_activo() AND NOT public.es_tecnico());

DROP POLICY IF EXISTS "tasas_cambio_insert_admin" ON public.tasas_cambio;
CREATE POLICY "tasas_cambio_insert_admin"
  ON public.tasas_cambio FOR INSERT TO authenticated
  WITH CHECK (public.es_admin());

-- SYSTEM_HEALTH_LOGS (Solo ADMIN y TECNICO)
DROP POLICY IF EXISTS "health_logs_select_admin_tecnico" ON public.system_health_logs;
CREATE POLICY "health_logs_select_admin_tecnico"
  ON public.system_health_logs FOR SELECT TO authenticated
  USING (public.es_admin() OR public.es_tecnico());

DROP POLICY IF EXISTS "health_logs_insert_admin_tecnico" ON public.system_health_logs;
CREATE POLICY "health_logs_insert_admin_tecnico"
  ON public.system_health_logs FOR INSERT TO authenticated
  WITH CHECK (public.es_admin() OR public.es_tecnico());

-- =============================================================================
-- 6. PERMISOS DE TABLAS, SECUENCIAS Y RPCs (Sin DELETE físico en ninguna tabla)
-- =============================================================================
GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, UPDATE ON public.configuracion TO authenticated;
GRANT SELECT, UPDATE ON public.configuracion_sistema TO authenticated;
GRANT SELECT, UPDATE ON public.configuracion_alertas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.categorias TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.movimientos TO authenticated;
GRANT SELECT ON public.arqueos TO authenticated;
GRANT SELECT, INSERT ON public.tasas_cambio TO authenticated;
GRANT SELECT, INSERT ON public.system_health_logs TO authenticated;

GRANT USAGE, SELECT ON SEQUENCE public.movimiento_folio_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.arqueo_folio_seq TO authenticated;

REVOKE ALL ON FUNCTION public.es_usuario_activo() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.es_usuario_activo() TO authenticated;

REVOKE ALL ON FUNCTION public.es_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.es_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.es_propietario() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.es_propietario() TO authenticated;

REVOKE ALL ON FUNCTION public.es_tecnico() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.es_tecnico() TO authenticated;

REVOKE ALL ON FUNCTION public.obtener_resumen_caja() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obtener_resumen_caja() TO authenticated;

REVOKE ALL ON FUNCTION public.anular_movimiento(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.anular_movimiento(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.registrar_traslado(public.payment_method, numeric, public.payment_method, numeric, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_traslado(public.payment_method, numeric, public.payment_method, numeric, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.registrar_arqueo(jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_arqueo(jsonb, text) TO authenticated;

REVOKE ALL ON FUNCTION public.crear_usuario_admin(text, text, text, public.user_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.crear_usuario_admin(text, text, text, public.user_role) TO authenticated;

REVOKE ALL ON FUNCTION public.actualizar_rol_usuario(uuid, public.user_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.actualizar_rol_usuario(uuid, public.user_role) TO authenticated;

REVOKE ALL ON FUNCTION public.actualizar_estado_usuario(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.actualizar_estado_usuario(uuid, boolean) TO authenticated;

-- =============================================================================
-- 7. STORAGE PRIVADO (comprobantes) Y SUPABASE REALTIME
-- =============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'comprobantes',
  'comprobantes',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "comprobantes_select_auth" ON storage.objects;
CREATE POLICY "comprobantes_select_auth"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'comprobantes');

DROP POLICY IF EXISTS "comprobantes_insert_auth" ON storage.objects;
CREATE POLICY "comprobantes_insert_auth"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'comprobantes');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'movimientos'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.movimientos;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'arqueos'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.arqueos;
  END IF;
END
$$;

-- Regla de seguridad: todo usuario promovido a Propietario debe cambiar su clave una vez
CREATE OR REPLACE FUNCTION public.exigir_cambio_clave_nuevo_propietario()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NEW.es_propietario = true AND (TG_OP = 'INSERT' OR COALESCE(OLD.es_propietario, false) = false) THEN
    UPDATE auth.users
    SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}'::jsonb,
        updated_at = now()
    WHERE id = NEW.id
      AND COALESCE((raw_user_meta_data ->> 'must_change_password')::boolean, false) = false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_exigir_cambio_clave_propietario ON public.profiles;
CREATE TRIGGER trg_exigir_cambio_clave_propietario
  AFTER INSERT OR UPDATE OF es_propietario ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.exigir_cambio_clave_nuevo_propietario();

-- =============================================================================
-- Para promover tu primer usuario a Administrador Principal (Propietario):
-- UPDATE public.profiles
--   SET rol = 'ADMIN', es_propietario = true
--   WHERE email = 'admin@ejemplo.com';
-- (El trigger exigirá cambiar la contraseña temporal una única vez al entrar.)
-- =============================================================================


-- =============================================================================
-- 8. CASILLAS DINÁMICAS MULTIMONEDA (paridad con migrations/20270101220000_casillas_dinamicas.sql)
-- =============================================================================

-- =============================================================================
-- KPITAL · Migración Supabase CLI: Casillas Dinámicas Multimoneda
-- Archivo: supabase/migrations/20270101220000_casillas_dinamicas.sql
--
-- Reemplaza las 3 casillas fijas (EFECTIVO_USD, EFECTIVO_VES, BOVEDA/DIGITAL)
-- por un sistema dinámico administrable desde Configuración:
--   - Tabla `monedas_tasas` (conversión referencial por USD)
--   - Tabla `casillas` (iconos, colores, arqueo, calculadora, permisos operador)
--   - Migración segura de `movimientos` y `arqueos` SIN pérdida de datos
--   - RPCs ACID dinámicos (`obtener_resumen_caja`, `registrar_traslado`, `registrar_arqueo`)
--   - RLS estricto (aislamiento total de TECNICO sobre tablas financieras)
--   - Realtime habilitado en `casillas` y `monedas_tasas`
--
-- Nota: revisar este archivo antes de ejecutar `supabase db push`.
-- =============================================================================

-- =============================================================================
-- 1. TABLA `monedas_tasas`
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.monedas_tasas (
  codigo text PRIMARY KEY CHECK (codigo = upper(trim(codigo)) AND char_length(codigo) BETWEEN 2 AND 10),
  nombre text NOT NULL CHECK (char_length(trim(nombre)) >= 2),
  simbolo text NOT NULL CHECK (char_length(trim(simbolo)) >= 1),
  tasa_por_usd numeric(14, 4) NOT NULL CHECK (tasa_por_usd > 0),
  es_automatica_bcv boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Semilla inicial (toma la última tasa VES de tasas_cambio o configuracion si existen)
DO $$
DECLARE
  v_ves_rate numeric(14, 4) := 54.8000;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'tasas_cambio'
  ) THEN
    SELECT tasa INTO v_ves_rate
    FROM public.tasas_cambio
    ORDER BY fecha DESC
    LIMIT 1;
  END IF;

  IF v_ves_rate IS NULL AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'configuracion'
  ) THEN
    SELECT exchange_rate_ves_per_usd INTO v_ves_rate
    FROM public.configuracion
    WHERE id = 1;
  END IF;

  v_ves_rate := COALESCE(NULLIF(v_ves_rate, 0), 54.8000);

  INSERT INTO public.monedas_tasas (codigo, nombre, simbolo, tasa_por_usd, es_automatica_bcv)
  VALUES
    ('USD', 'Dólar Estadounidense', '$',     1.0000,    false),
    ('VES', 'Bolívar Venezolano',    'Bs.',   v_ves_rate, true),
    ('EUR', 'Euro',                  '€',     0.9200,    false),
    ('COP', 'Peso Colombiano',       'COP $', 4200.0000, false)
  ON CONFLICT (codigo) DO NOTHING;
END
$$;

-- Garantizar que la moneda base USD siempre tenga tasa 1.0000
CREATE OR REPLACE FUNCTION public.enforce_usd_base_rate()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.codigo = 'USD' THEN
    NEW.tasa_por_usd := 1.0000;
    NEW.es_automatica_bcv := false;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_usd_base_rate ON public.monedas_tasas;
CREATE TRIGGER trg_enforce_usd_base_rate
  BEFORE INSERT OR UPDATE ON public.monedas_tasas
  FOR EACH ROW EXECUTE FUNCTION public.enforce_usd_base_rate();

-- =============================================================================
-- 2. TABLA `casillas`
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.casillas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text NOT NULL UNIQUE CHECK (char_length(trim(codigo)) >= 2),
  nombre text NOT NULL CHECK (char_length(trim(nombre)) >= 2),
  moneda_codigo text NOT NULL REFERENCES public.monedas_tasas(codigo),
  icono text NOT NULL DEFAULT 'Wallet' CHECK (
    icono IN ('Banknote', 'Coins', 'Vault', 'Landmark', 'CreditCard', 'Wallet')
  ),
  color text NOT NULL DEFAULT 'emerald' CHECK (
    color IN ('emerald', 'blue', 'purple', 'amber', 'rose', 'slate')
  ),
  incluir_en_arqueo boolean NOT NULL DEFAULT true,
  usa_calculadora_billetes boolean NOT NULL DEFAULT false,
  operador_puede_sacar boolean NOT NULL DEFAULT true,
  orden integer NOT NULL DEFAULT 0,
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_casillas_orden ON public.casillas (orden ASC, created_at ASC);

-- Precargar las 3 casillas iniciales conservando nombres personalizados de configuracion_sistema si existe
DO $$
DECLARE
  v_label_usd text := 'Efectivo USD';
  v_label_ves text := 'Efectivo VES';
  v_label_boveda text := 'Bóveda';
  v_op_boveda boolean := true;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'configuracion_sistema'
  ) THEN
    SELECT
      NULLIF(trim(etiqueta_usd), ''),
      NULLIF(trim(etiqueta_ves), ''),
      NULLIF(trim(etiqueta_boveda), ''),
      operador_puede_sacar_boveda
    INTO v_label_usd, v_label_ves, v_label_boveda, v_op_boveda
    FROM public.configuracion_sistema
    WHERE id = 1;
  END IF;

  -- Reasignar defaults si configuracion_sistema no existía o estaba vacía (SELECT INTO deja NULL si 0 filas)
  v_label_usd    := COALESCE(v_label_usd, 'Efectivo USD');
  v_label_ves    := COALESCE(v_label_ves, 'Efectivo VES');
  v_label_boveda := COALESCE(v_label_boveda, 'Bóveda');
  v_op_boveda    := COALESCE(v_op_boveda, true);

  INSERT INTO public.casillas (
    codigo, nombre, moneda_codigo, icono, color,
    incluir_en_arqueo, usa_calculadora_billetes, operador_puede_sacar, orden, activa
  )
  VALUES
    ('efectivo_usd', v_label_usd,    'USD', 'Banknote', 'emerald', true,  true,  true,       1, true),
    ('efectivo_ves', v_label_ves,    'VES', 'Coins',    'blue',    true,  true,  true,       2, true),
    ('boveda',       v_label_boveda, 'USD', 'Vault',    'purple',  false, false, v_op_boveda, 3, true)
  ON CONFLICT (codigo) DO NOTHING;
END
$$;

-- =============================================================================
-- 3. MIGRACIÓN DE `movimientos` (Agregar `casilla_id` y `moneda_codigo`)
-- =============================================================================
ALTER TABLE public.movimientos
  ADD COLUMN IF NOT EXISTS casilla_id uuid REFERENCES public.casillas(id),
  ADD COLUMN IF NOT EXISTS moneda_codigo text REFERENCES public.monedas_tasas(codigo);

-- Ampliar precisión de tasa_cambio para conversiones inversas pequeñas (ej. COP -> USD)
ALTER TABLE public.movimientos
  ALTER COLUMN tasa_cambio TYPE numeric(14, 6);

-- Quitar constraint estático antiguo que limitaba métodos/monedas a USD/VES fijos
ALTER TABLE public.movimientos
  DROP CONSTRAINT IF EXISTS chk_metodo_moneda;

-- Hacer columnas legadas nullable para permitir nuevas casillas/monedas dinámicas
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'movimientos' AND column_name = 'metodo'
  ) THEN
    ALTER TABLE public.movimientos ALTER COLUMN metodo DROP NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'movimientos' AND column_name = 'moneda'
  ) THEN
    ALTER TABLE public.movimientos ALTER COLUMN moneda DROP NOT NULL;
  END IF;
END
$$;

-- Migrar registros históricos según `metodo` (EFECTIVO_USD / EFECTIVO_VES / BOVEDA / DIGITAL)
DO $$
DECLARE
  v_id_usd uuid;
  v_id_ves uuid;
  v_id_boveda uuid;
BEGIN
  SELECT id INTO v_id_usd    FROM public.casillas WHERE codigo = 'efectivo_usd';
  SELECT id INTO v_id_ves    FROM public.casillas WHERE codigo = 'efectivo_ves';
  SELECT id INTO v_id_boveda FROM public.casillas WHERE codigo = 'boveda';

  -- Deshabilitar triggers de usuario temporalmente para que enforce_movimiento_immutability no bloquee el backfill
  ALTER TABLE public.movimientos DISABLE TRIGGER USER;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'movimientos' AND column_name = 'metodo'
  ) THEN
    UPDATE public.movimientos
    SET casilla_id = CASE metodo::text
      WHEN 'EFECTIVO_USD' THEN v_id_usd
      WHEN 'EFECTIVO_VES' THEN v_id_ves
      WHEN 'BOVEDA'       THEN v_id_boveda
      WHEN 'DIGITAL'      THEN v_id_boveda
      ELSE v_id_usd
    END
    WHERE casilla_id IS NULL;
  ELSE
    UPDATE public.movimientos
    SET casilla_id = v_id_usd
    WHERE casilla_id IS NULL;
  END IF;

  -- Poblar moneda_codigo desde la casilla asociada
  UPDATE public.movimientos m
  SET moneda_codigo = c.moneda_codigo
  FROM public.casillas c
  WHERE m.casilla_id = c.id
    AND m.moneda_codigo IS NULL;

  -- Rehabilitar triggers de usuario inmediatamente después del backfill
  ALTER TABLE public.movimientos ENABLE TRIGGER USER;
END
$$;

ALTER TABLE public.movimientos
  ALTER COLUMN casilla_id SET NOT NULL,
  ALTER COLUMN moneda_codigo SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_movimientos_estado_casilla
  ON public.movimientos (estado, casilla_id);

-- Trigger: prohibir DELETE físico en `casillas` si ya tiene movimientos asociados
CREATE OR REPLACE FUNCTION public.prevent_casilla_delete_with_movements()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.movimientos WHERE casilla_id = OLD.id) THEN
    RAISE EXCEPTION 'No se puede eliminar la casilla "%" porque tiene movimientos asociados. Desactívala cambiando activa = FALSE.', OLD.nombre
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_no_delete_casillas_con_movimientos ON public.casillas;
CREATE TRIGGER trg_no_delete_casillas_con_movimientos
  BEFORE DELETE ON public.casillas
  FOR EACH ROW EXECUTE FUNCTION public.prevent_casilla_delete_with_movements();

-- Trigger: prohibir cambiar moneda_codigo o codigo en casillas que ya tengan historial
CREATE OR REPLACE FUNCTION public.prevent_casilla_currency_or_code_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF (NEW.moneda_codigo IS DISTINCT FROM OLD.moneda_codigo OR NEW.codigo IS DISTINCT FROM OLD.codigo)
     AND EXISTS (SELECT 1 FROM public.movimientos WHERE casilla_id = OLD.id) THEN
    RAISE EXCEPTION 'No se puede cambiar la moneda ni el código interno de la casilla "%" porque ya tiene movimientos asociados.', OLD.nombre
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_casilla_history ON public.casillas;
CREATE TRIGGER trg_protect_casilla_history
  BEFORE UPDATE ON public.casillas
  FOR EACH ROW EXECUTE FUNCTION public.prevent_casilla_currency_or_code_change();

-- Actualizar trigger de inmutabilidad en `movimientos` para blindar `casilla_id` y `moneda_codigo`
CREATE OR REPLACE FUNCTION public.enforce_movimiento_immutability()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.estado = 'ANULADO' THEN
    RAISE EXCEPTION 'El movimiento % ya está ANULADO y no puede modificarse.', OLD.folio;
  END IF;

  IF NEW.id <> OLD.id
     OR NEW.folio <> OLD.folio
     OR NEW.fecha <> OLD.fecha
     OR NEW.tipo <> OLD.tipo
     OR NEW.direccion <> OLD.direccion
     OR NEW.casilla_id <> OLD.casilla_id
     OR NEW.moneda_codigo <> OLD.moneda_codigo
     OR NEW.tasa_cambio <> OLD.tasa_cambio
     OR NEW.categoria_id <> OLD.categoria_id
     OR NEW.categoria_nombre <> OLD.categoria_nombre
     OR NEW.monto <> OLD.monto
     OR NEW.tercero <> OLD.tercero
     OR COALESCE(NEW.referencia, '') <> COALESCE(OLD.referencia, '')
     OR NEW.nota <> OLD.nota
     OR NEW.usuario_id <> OLD.usuario_id
     OR COALESCE(NEW.arqueo_folio, '') <> COALESCE(OLD.arqueo_folio, '')
     OR NEW.transfer_group_id IS DISTINCT FROM OLD.transfer_group_id
     OR COALESCE(NEW.comprobante_url, '') <> COALESCE(OLD.comprobante_url, '') THEN
    RAISE EXCEPTION 'Los datos contables de un movimiento son inmutables. Solo se permite anularlo cambiando estado a ANULADO.';
  END IF;

  IF NEW.estado <> 'ANULADO' THEN
    RAISE EXCEPTION 'Transición de estado inválida.';
  END IF;

  IF NEW.motivo_anulacion IS NULL OR char_length(trim(NEW.motivo_anulacion)) < 5 THEN
    RAISE EXCEPTION 'El motivo de anulación es obligatorio (mínimo 5 caracteres).';
  END IF;

  NEW.anulado_en := COALESCE(NEW.anulado_en, now());
  RETURN NEW;
END;
$$;

-- =============================================================================
-- 4. ACTUALIZACIÓN DE `arqueos` (Snapshot dinámico `detalle_casillas`)
-- =============================================================================
ALTER TABLE public.arqueos
  ADD COLUMN IF NOT EXISTS detalle_casillas jsonb NOT NULL DEFAULT '[]'::jsonb;

-- =============================================================================
-- 5. RPCs ACID DINÁMICOS
-- =============================================================================

-- Limpiar firmas antiguas si existen para evitar ambigüedad
DROP FUNCTION IF EXISTS public.registrar_traslado(public.payment_method, numeric, public.payment_method, numeric, numeric, text);
DROP FUNCTION IF EXISTS public.registrar_arqueo(jsonb, text);

-- RPC: Resumen en tiempo real consolidado en USD (SOLO ADMIN)
CREATE OR REPLACE FUNCTION public.obtener_resumen_caja()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ves_rate numeric(14, 4) := 54.8000;
  v_today_in_usd numeric(14, 2) := 0;
  v_today_out_usd numeric(14, 2) := 0;
  v_total_usd numeric(14, 2) := 0;
  v_active_count integer := 0;
  v_voided_count integer := 0;
  v_today_count integer := 0;
  v_casillas_json jsonb := '[]'::jsonb;
  v_rec record;
  v_native_bal numeric(14, 2);
  v_bal_usd numeric(14, 2);
  v_today_in_native numeric(14, 2);
  v_today_out_native numeric(14, 2);
  v_count integer;
  v_tasa numeric(14, 4);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede consultar el saldo en tiempo real.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(tasa_por_usd, 54.8000) INTO v_ves_rate
  FROM public.monedas_tasas
  WHERE codigo = 'VES';
  v_ves_rate := COALESCE(NULLIF(v_ves_rate, 0), 54.8000);

  SELECT
    count(*) FILTER (WHERE estado = 'ACTIVO'),
    count(*) FILTER (WHERE estado = 'ANULADO'),
    count(*) FILTER (WHERE estado = 'ACTIVO' AND fecha::date = CURRENT_DATE AND tipo <> 'TRASLADO')
  INTO v_active_count, v_voided_count, v_today_count
  FROM public.movimientos;

  FOR v_rec IN
    SELECT
      c.id,
      c.codigo,
      c.nombre,
      c.moneda_codigo,
      c.icono,
      c.color,
      c.incluir_en_arqueo,
      c.usa_calculadora_billetes,
      c.operador_puede_sacar,
      c.orden,
      m.simbolo,
      m.tasa_por_usd
    FROM public.casillas c
    JOIN public.monedas_tasas m ON m.codigo = c.moneda_codigo
    WHERE c.activa = true
    ORDER BY c.orden ASC, c.created_at ASC
  LOOP
    v_tasa := COALESCE(NULLIF(v_rec.tasa_por_usd, 0), 1.0000);

    SELECT
      COALESCE(SUM(CASE WHEN direccion = 'ENTRADA' THEN monto ELSE -monto END), 0),
      COALESCE(SUM(CASE WHEN fecha::date = CURRENT_DATE AND tipo <> 'TRASLADO' AND direccion = 'ENTRADA' THEN monto ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN fecha::date = CURRENT_DATE AND tipo <> 'TRASLADO' AND direccion = 'SALIDA' THEN monto ELSE 0 END), 0),
      count(*)
    INTO v_native_bal, v_today_in_native, v_today_out_native, v_count
    FROM public.movimientos
    WHERE estado = 'ACTIVO' AND casilla_id = v_rec.id;

    v_native_bal := round(v_native_bal, 2);
    v_today_in_native := round(v_today_in_native, 2);
    v_today_out_native := round(v_today_out_native, 2);
    v_bal_usd := CASE
      WHEN v_rec.moneda_codigo = 'USD' THEN v_native_bal
      ELSE round(v_native_bal / v_tasa, 2)
    END;

    v_total_usd := round(v_total_usd + v_bal_usd, 2);

    IF v_rec.moneda_codigo = 'USD' THEN
      v_today_in_usd := round(v_today_in_usd + v_today_in_native, 2);
      v_today_out_usd := round(v_today_out_usd + v_today_out_native, 2);
    ELSE
      v_today_in_usd := round(v_today_in_usd + round(v_today_in_native / v_tasa, 2), 2);
      v_today_out_usd := round(v_today_out_usd + round(v_today_out_native / v_tasa, 2), 2);
    END IF;

    v_casillas_json := v_casillas_json || jsonb_build_array(
      jsonb_build_object(
        'casillaId', v_rec.id,
        'codigo', v_rec.codigo,
        'nombre', v_rec.nombre,
        'currencyCode', v_rec.moneda_codigo,
        'currencySymbol', v_rec.simbolo,
        'ratePerUsd', v_tasa,
        'icono', v_rec.icono,
        'color', v_rec.color,
        'nativeBalance', v_native_bal,
        'balanceInUsd', v_bal_usd,
        'todayInflowsNative', v_today_in_native,
        'todayOutflowsNative', v_today_out_native,
        'activeCount', v_count
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'totalAvailableUsd', v_total_usd,
    'todayInflowsUsd', v_today_in_usd,
    'todayOutflowsUsd', v_today_out_usd,
    'todayNetUsd', round(v_today_in_usd - v_today_out_usd, 2),
    'casillas', v_casillas_json,
    'exchangeRateVesPerUsd', round(v_ves_rate, 2),
    'totalActiveMovements', v_active_count,
    'totalVoidedMovements', v_voided_count,
    'todayMovementsCount', v_today_count,
    'lastUpdatedAt', now()
  );
END;
$$;

-- RPC ACID: Canje / Traslado entre cualquier par de casillas activas
CREATE OR REPLACE FUNCTION public.registrar_traslado(
  p_casilla_origen_id uuid,
  p_monto_origen numeric,
  p_casilla_destino_id uuid,
  p_monto_destino numeric,
  p_tasa numeric,
  p_nota text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
  v_origen public.casillas;
  v_destino public.casillas;
  v_group_id uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_monto_origen numeric(14, 2) := round(COALESCE(p_monto_origen, 0), 2);
  v_monto_destino numeric(14, 2) := round(COALESCE(p_monto_destino, 0), 2);
  v_tasa numeric(14, 6) := round(COALESCE(p_tasa, 0), 6);
  v_nota_base text;
  v_ref text;
  v_salida public.movimientos;
  v_entrada public.movimientos;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF v_profile.id IS NULL OR v_profile.activo = false THEN
    RAISE EXCEPTION 'Cuenta desactivada o perfil no encontrado.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.rol = 'TECNICO' THEN
    RAISE EXCEPTION 'Permiso denegado: el rol TECNICO no puede registrar traslados reales.'
      USING ERRCODE = '42501';
  END IF;

  IF p_casilla_origen_id = p_casilla_destino_id THEN
    RAISE EXCEPTION 'La casilla de origen y la de destino deben ser diferentes.';
  END IF;
  IF v_monto_origen <= 0 OR v_monto_destino <= 0 OR v_tasa <= 0 THEN
    RAISE EXCEPTION 'Montos y tasa deben ser mayores a 0.';
  END IF;

  SELECT * INTO v_origen FROM public.casillas WHERE id = p_casilla_origen_id AND activa = true;
  IF v_origen.id IS NULL THEN
    RAISE EXCEPTION 'La casilla de origen no existe o está desactivada.';
  END IF;

  SELECT * INTO v_destino FROM public.casillas WHERE id = p_casilla_destino_id AND activa = true;
  IF v_destino.id IS NULL THEN
    RAISE EXCEPTION 'La casilla de destino no existe o está desactivada.';
  END IF;

  IF v_profile.rol = 'OPERADOR' AND NOT v_origen.operador_puede_sacar THEN
    RAISE EXCEPTION 'Permiso denegado: el operador no tiene permiso para sacar dinero de "%".', v_origen.nombre
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(77202602);

  v_ref := 'TR-' || upper(substr(replace(v_group_id::text, '-', ''), 1, 8));
  v_nota_base := COALESCE(
    NULLIF(trim(p_nota), ''),
    'Canje / Traslado interno de ' || v_origen.nombre || ' a ' || v_destino.nombre
  );

  -- Columnas legadas `metodo` y `moneda` quedan en NULL para evitar casts incompatibles con enums antiguos
  INSERT INTO public.movimientos (
    fecha, tipo, direccion, casilla_id, moneda_codigo, metodo, moneda, tasa_cambio,
    categoria_id, categoria_nombre, monto, tercero, referencia, nota,
    estado, transfer_group_id, usuario_id, usuario_nombre
  )
  VALUES (
    v_now, 'TRASLADO', 'SALIDA', v_origen.id, v_origen.moneda_codigo,
    NULL, NULL, v_tasa,
    'cat-traslado', 'Canje / Traslado', v_monto_origen,
    'Traslado interno → ' || v_destino.nombre,
    v_ref, v_nota_base, 'ACTIVO', v_group_id, v_profile.id, v_profile.nombre
  )
  RETURNING * INTO v_salida;

  INSERT INTO public.movimientos (
    fecha, tipo, direccion, casilla_id, moneda_codigo, metodo, moneda, tasa_cambio,
    categoria_id, categoria_nombre, monto, tercero, referencia, nota,
    estado, transfer_group_id, usuario_id, usuario_nombre
  )
  VALUES (
    v_now, 'TRASLADO', 'ENTRADA', v_destino.id, v_destino.moneda_codigo,
    NULL, NULL, v_tasa,
    'cat-traslado', 'Canje / Traslado', v_monto_destino,
    'Traslado interno ← ' || v_origen.nombre,
    v_ref, v_nota_base, 'ACTIVO', v_group_id, v_profile.id, v_profile.nombre
  )
  RETURNING * INTO v_entrada;

  RETURN jsonb_build_object(
    'transferGroupId', v_group_id,
    'reference', v_ref,
    'salida', to_jsonb(v_salida),
    'entrada', to_jsonb(v_entrada)
  );
END;
$$;

-- RPC ACID: Arqueo Ciego Dinámico (evalúa SOLO casillas activas con incluir_en_arqueo = true)
-- p_conteos: { "<casilla_id>": 1200.50, ... }
-- p_desglose_billetes: { "<casilla_id>": { "denominations": [...], "looseAmount": 0, "reference": null }, ... }
CREATE OR REPLACE FUNCTION public.registrar_arqueo(
  p_conteos jsonb,
  p_desglose_billetes jsonb DEFAULT '{}'::jsonb,
  p_observaciones text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_profile public.profiles;
  v_ves_rate numeric(14, 4) := 54.8000;
  v_folio text;
  v_now timestamptz := now();
  v_arqueo_id uuid;
  v_rec record;
  v_casilla_key text;
  v_detail jsonb;
  v_counted numeric(14, 2);
  v_expected numeric(14, 2);
  v_diff numeric(14, 2);
  v_tasa numeric(14, 6);
  v_expected_usd numeric(14, 2);
  v_counted_usd numeric(14, 2);
  v_diff_usd numeric(14, 2);
  v_status text;
  v_has_faltante boolean := false;
  v_has_sobrante boolean := false;
  v_overall_status public.arqueo_status;
  v_total_expected_usd numeric(14, 2) := 0;
  v_total_counted_usd numeric(14, 2) := 0;
  v_total_diff_usd numeric(14, 2) := 0;
  v_expected_map jsonb := '{}'::jsonb;
  v_counted_map jsonb := '{}'::jsonb;
  v_diff_map jsonb := '{}'::jsonb;
  v_billetes_map jsonb := '{}'::jsonb;
  v_detalle_casillas jsonb := '[]'::jsonb;
  v_adj_count integer := 0;
  v_adj_id uuid;
  v_adj_folio text;
  v_cat_nombre text;
  v_loose numeric(14, 2);
  v_ref text;
  v_denoms jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF v_profile.id IS NULL OR v_profile.activo = false THEN
    RAISE EXCEPTION 'Cuenta desactivada o perfil no encontrado.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.rol = 'TECNICO' THEN
    RAISE EXCEPTION 'Permiso denegado: el rol TECNICO no puede registrar arqueos reales.'
      USING ERRCODE = '42501';
  END IF;

  IF p_conteos IS NULL OR jsonb_typeof(p_conteos) <> 'object' THEN
    RAISE EXCEPTION 'Debes enviar un objeto JSON con los conteos { casilla_id: monto }.';
  END IF;

  PERFORM pg_advisory_xact_lock(77202601);

  SELECT COALESCE(tasa_por_usd, 54.8000) INTO v_ves_rate
  FROM public.monedas_tasas WHERE codigo = 'VES';
  v_ves_rate := COALESCE(NULLIF(v_ves_rate, 0), 54.8000);

  SELECT nombre INTO v_cat_nombre FROM public.categorias WHERE id = 'cat-ajuste-arqueo';
  v_cat_nombre := COALESCE(v_cat_nombre, 'Ajuste de Arqueo');

  v_folio := 'ARQ-' || lpad(nextval('public.arqueo_folio_seq')::text, 5, '0');

  FOR v_rec IN
    SELECT
      c.id,
      c.codigo,
      c.nombre,
      c.moneda_codigo,
      c.icono,
      c.color,
      m.simbolo,
      m.tasa_por_usd
    FROM public.casillas c
    JOIN public.monedas_tasas m ON m.codigo = c.moneda_codigo
    WHERE c.activa = true AND c.incluir_en_arqueo = true
    ORDER BY c.orden ASC, c.created_at ASC
  LOOP
    v_casilla_key := v_rec.id::text;
    IF NOT (p_conteos ? v_casilla_key) THEN
      RAISE EXCEPTION 'Falta el conteo para la casilla "%".', v_rec.nombre;
    END IF;

    v_counted := round(COALESCE((p_conteos ->> v_casilla_key)::numeric, 0), 2);
    IF v_counted < 0 THEN
      RAISE EXCEPTION 'El monto contado para "%" no puede ser negativo.', v_rec.nombre;
    END IF;

    v_detail := COALESCE(p_desglose_billetes -> v_casilla_key, '{}'::jsonb);
    v_denoms := COALESCE(v_detail -> 'denominations', '[]'::jsonb);
    v_loose := round(COALESCE((v_detail ->> 'looseAmount')::numeric, 0), 2);
    v_ref := NULLIF(trim(COALESCE(v_detail ->> 'reference', '')), '');
    v_tasa := COALESCE(NULLIF(v_rec.tasa_por_usd, 0), 1.0000);

    SELECT round(COALESCE(SUM(CASE WHEN direccion = 'ENTRADA' THEN monto ELSE -monto END), 0), 2)
    INTO v_expected
    FROM public.movimientos
    WHERE estado = 'ACTIVO' AND casilla_id = v_rec.id;

    v_diff := round(v_counted - v_expected, 2);
    IF abs(v_diff) < 0.01 THEN v_diff := 0; END IF;

    IF v_diff = 0 THEN
      v_status := 'CUADRADO';
    ELSIF v_diff > 0 THEN
      v_status := 'SOBRANTE';
      v_has_sobrante := true;
    ELSE
      v_status := 'FALTANTE';
      v_has_faltante := true;
    END IF;

    v_expected_usd := CASE WHEN v_rec.moneda_codigo = 'USD' THEN v_expected ELSE round(v_expected / v_tasa, 2) END;
    v_counted_usd := CASE WHEN v_rec.moneda_codigo = 'USD' THEN v_counted ELSE round(v_counted / v_tasa, 2) END;
    v_diff_usd := round(v_counted_usd - v_expected_usd, 2);
    IF abs(v_diff_usd) < 0.01 THEN v_diff_usd := 0; END IF;

    v_total_expected_usd := round(v_total_expected_usd + v_expected_usd, 2);
    v_total_counted_usd := round(v_total_counted_usd + v_counted_usd, 2);

    v_expected_map := jsonb_set(v_expected_map, ARRAY[v_casilla_key], to_jsonb(v_expected));
    v_counted_map := jsonb_set(v_counted_map, ARRAY[v_casilla_key], to_jsonb(v_counted));
    v_diff_map := jsonb_set(v_diff_map, ARRAY[v_casilla_key], to_jsonb(v_diff));
    v_billetes_map := jsonb_set(
      v_billetes_map,
      ARRAY[v_casilla_key],
      jsonb_build_object(
        'denominations', v_denoms,
        'looseAmount', v_loose,
        'reference', v_ref
      )
    );

    v_adj_id := NULL;
    v_adj_folio := NULL;

    IF v_diff <> 0 THEN
      v_adj_count := v_adj_count + 1;

      -- Columnas legadas `metodo` y `moneda` quedan en NULL para evitar casts incompatibles con enums antiguos
      INSERT INTO public.movimientos (
        fecha, tipo, direccion, casilla_id, moneda_codigo, metodo, moneda, tasa_cambio,
        categoria_id, categoria_nombre, monto, tercero, referencia, nota,
        estado, arqueo_folio, usuario_id, usuario_nombre
      )
      VALUES (
        v_now,
        'AJUSTE_ARQUEO',
        CASE WHEN v_diff > 0 THEN 'ENTRADA'::public.movement_direction ELSE 'SALIDA'::public.movement_direction END,
        v_rec.id,
        v_rec.moneda_codigo,
        NULL,
        NULL,
        v_tasa,
        'cat-ajuste-arqueo',
        v_cat_nombre,
        abs(v_diff),
        'Arqueo Ciego (' || v_profile.nombre || ')',
        v_folio,
        (CASE WHEN v_diff > 0 THEN 'Sobrante' ELSE 'Faltante' END) ||
          ' detectado en ' || v_folio || ' (' || v_rec.nombre || ') · Sistema: ' ||
          v_expected::text || ' vs Contado: ' || v_counted::text,
        'ACTIVO',
        v_folio,
        v_profile.id,
        v_profile.nombre
      )
      RETURNING id, folio INTO v_adj_id, v_adj_folio;
    END IF;

    v_detalle_casillas := v_detalle_casillas || jsonb_build_array(
      jsonb_build_object(
        'casillaId', v_rec.id,
        'casillaCodigo', v_rec.codigo,
        'casillaNombre', v_rec.nombre,
        'currencyCode', v_rec.moneda_codigo,
        'currencySymbol', v_rec.simbolo,
        'ratePerUsd', v_tasa,
        'expectedAmount', v_expected,
        'countedAmount', v_counted,
        'difference', v_diff,
        'expectedUsd', v_expected_usd,
        'countedUsd', v_counted_usd,
        'differenceUsd', v_diff_usd,
        'status', v_status,
        'denominations', v_denoms,
        'looseAmount', v_loose,
        'reference', v_ref,
        'adjustmentMovementId', v_adj_id,
        'adjustmentMovementFolio', v_adj_folio
      )
    );
  END LOOP;

  IF jsonb_array_length(v_detalle_casillas) = 0 THEN
    RAISE EXCEPTION 'No hay casillas activas marcadas para incluir en arqueo diario.';
  END IF;

  v_total_diff_usd := round(v_total_counted_usd - v_total_expected_usd, 2);
  IF abs(v_total_diff_usd) < 0.01 THEN v_total_diff_usd := 0; END IF;

  IF v_has_faltante AND v_has_sobrante THEN
    v_overall_status := 'MIXTO';
  ELSIF v_has_faltante THEN
    v_overall_status := 'FALTANTE';
  ELSIF v_has_sobrante THEN
    v_overall_status := 'SOBRANTE';
  ELSE
    v_overall_status := 'CUADRADO';
  END IF;

  INSERT INTO public.arqueos (
    folio, fecha, usuario_id, usuario_nombre, tasa_cambio,
    total_esperado, total_contado, desglose_billetes, diferencias,
    detalle_casillas,
    total_esperado_usd, total_contado_usd, total_diferencia_usd,
    estado_general, ajustes_count, observaciones
  )
  VALUES (
    v_folio, v_now, v_profile.id, v_profile.nombre, round(v_ves_rate, 2),
    v_expected_map, v_counted_map, v_billetes_map, v_diff_map,
    v_detalle_casillas,
    v_total_expected_usd, v_total_counted_usd, v_total_diff_usd,
    v_overall_status, v_adj_count,
    COALESCE(NULLIF(trim(p_observaciones), ''), 'Arqueo ciego de caja única')
  )
  RETURNING id INTO v_arqueo_id;

  RETURN jsonb_build_object(
    'id', v_arqueo_id,
    'folio', v_folio,
    'createdAt', v_now,
    'createdBy', v_profile.nombre,
    'exchangeRateVesPerUsd', round(v_ves_rate, 2),
    'items', v_detalle_casillas,
    'totalExpectedUsd', v_total_expected_usd,
    'totalCountedUsd', v_total_counted_usd,
    'totalDifferenceUsd', v_total_diff_usd,
    'overallStatus', v_overall_status,
    'note', COALESCE(NULLIF(trim(p_observaciones), ''), 'Arqueo ciego de caja única'),
    'adjustmentsCount', v_adj_count
  );
END;
$$;

-- =============================================================================
-- 6. RLS, PERMISOS Y REALTIME
-- =============================================================================
ALTER TABLE public.monedas_tasas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casillas ENABLE ROW LEVEL SECURITY;

-- MONEDAS_TASAS (ADMIN y OPERADOR leen; solo ADMIN inserta/actualiza; TECNICO aislado)
DROP POLICY IF EXISTS "monedas_tasas_select_auth" ON public.monedas_tasas;
CREATE POLICY "monedas_tasas_select_auth"
  ON public.monedas_tasas FOR SELECT TO authenticated
  USING (public.es_usuario_activo() AND NOT public.es_tecnico());

DROP POLICY IF EXISTS "monedas_tasas_insert_admin" ON public.monedas_tasas;
CREATE POLICY "monedas_tasas_insert_admin"
  ON public.monedas_tasas FOR INSERT TO authenticated
  WITH CHECK (public.es_admin());

DROP POLICY IF EXISTS "monedas_tasas_update_admin" ON public.monedas_tasas;
CREATE POLICY "monedas_tasas_update_admin"
  ON public.monedas_tasas FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- CASILLAS (ADMIN y OPERADOR leen; solo ADMIN inserta/actualiza; TECNICO aislado)
DROP POLICY IF EXISTS "casillas_select_auth" ON public.casillas;
CREATE POLICY "casillas_select_auth"
  ON public.casillas FOR SELECT TO authenticated
  USING (public.es_usuario_activo() AND NOT public.es_tecnico());

DROP POLICY IF EXISTS "casillas_insert_admin" ON public.casillas;
CREATE POLICY "casillas_insert_admin"
  ON public.casillas FOR INSERT TO authenticated
  WITH CHECK (public.es_admin());

DROP POLICY IF EXISTS "casillas_update_admin" ON public.casillas;
CREATE POLICY "casillas_update_admin"
  ON public.casillas FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

-- MOVIMIENTOS INSERT respetando `casillas.activa` y `casillas.operador_puede_sacar`
DROP POLICY IF EXISTS "movimientos_insert_auth" ON public.movimientos;
CREATE POLICY "movimientos_insert_auth"
  ON public.movimientos FOR INSERT TO authenticated
  WITH CHECK (
    public.es_usuario_activo()
    AND NOT public.es_tecnico()
    AND usuario_id = auth.uid()
    AND estado = 'ACTIVO'
    AND tipo IN ('ENTRADA', 'SALIDA')
    AND EXISTS (
      SELECT 1
      FROM public.casillas c
      WHERE c.id = casilla_id
        AND c.activa = true
        AND c.moneda_codigo = movimientos.moneda_codigo
        AND (
          public.es_admin()
          OR tipo <> 'SALIDA'
          OR c.operador_puede_sacar = true
        )
    )
  );

-- Grants (sin DELETE físico en casillas ni monedas_tasas)
GRANT SELECT, INSERT, UPDATE ON public.monedas_tasas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.casillas TO authenticated;

REVOKE ALL ON FUNCTION public.obtener_resumen_caja() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obtener_resumen_caja() TO authenticated;

REVOKE ALL ON FUNCTION public.registrar_traslado(uuid, numeric, uuid, numeric, numeric, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_traslado(uuid, numeric, uuid, numeric, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.registrar_arqueo(jsonb, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.registrar_arqueo(jsonb, jsonb, text) TO authenticated;

-- Habilitar Realtime para `casillas` y `monedas_tasas`
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'casillas'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.casillas;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'monedas_tasas'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.monedas_tasas;
  END IF;
END
$$;
