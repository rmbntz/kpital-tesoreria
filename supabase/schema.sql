-- =============================================================================
-- KPITAL · Esquema Unificado Completo (PostgreSQL / Supabase)
-- Ejecuta este único archivo en el SQL Editor de un proyecto nuevo de Supabase.
-- Incluye: enums, secuencias, tablas, semillas base, RPCs ACID, triggers, RLS, Storage y Realtime.
-- =============================================================================

-- 1. ENUMS
CREATE TYPE public.arqueo_status AS ENUM ('CUADRADO', 'SOBRANTE', 'FALTANTE', 'MIXTO');
CREATE TYPE public.category_type AS ENUM ('ENTRADA', 'SALIDA');
CREATE TYPE public.currency_code AS ENUM ('USD', 'VES');
CREATE TYPE public.movement_direction AS ENUM ('ENTRADA', 'SALIDA');
CREATE TYPE public.movement_status AS ENUM ('ACTIVO', 'ANULADO');
CREATE TYPE public.movement_type AS ENUM ('ENTRADA', 'SALIDA', 'AJUSTE_ARQUEO', 'TRASLADO');
CREATE TYPE public.payment_method AS ENUM ('EFECTIVO_USD', 'EFECTIVO_VES', 'BOVEDA');
CREATE TYPE public.user_role AS ENUM ('ADMIN', 'OPERADOR', 'TECNICO');

-- 2. SECUENCIAS
CREATE SEQUENCE IF NOT EXISTS public.arqueo_folio_seq START 1 INCREMENT 1;
CREATE SEQUENCE IF NOT EXISTS public.movimiento_folio_seq START 1 INCREMENT 1;

-- 3. TABLAS Y COLUMNAS
CREATE TABLE public.arqueos (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  folio text NOT NULL DEFAULT ('ARQ-'::text || lpad((nextval('arqueo_folio_seq'::regclass))::text, 5, '0'::text)),
  fecha timestamptz NOT NULL DEFAULT now(),
  usuario_id uuid NOT NULL,
  usuario_nombre text NOT NULL,
  tasa_cambio numeric(14, 2) NOT NULL,
  total_esperado jsonb NOT NULL,
  total_contado jsonb NOT NULL,
  desglose_billetes jsonb NOT NULL DEFAULT '{}'::jsonb,
  diferencias jsonb NOT NULL,
  total_esperado_usd numeric(14, 2) NOT NULL,
  total_contado_usd numeric(14, 2) NOT NULL,
  total_diferencia_usd numeric(14, 2) NOT NULL,
  estado_general arqueo_status NOT NULL,
  ajustes_count integer NOT NULL DEFAULT 0,
  observaciones text NOT NULL DEFAULT ''::text,
  detalle_casillas jsonb NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE public.casillas (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  codigo text NOT NULL,
  nombre text NOT NULL,
  moneda_codigo text NOT NULL,
  icono text NOT NULL DEFAULT 'Wallet'::text,
  color text NOT NULL DEFAULT 'emerald'::text,
  incluir_en_arqueo boolean NOT NULL DEFAULT true,
  usa_calculadora_billetes boolean NOT NULL DEFAULT false,
  operador_puede_sacar boolean NOT NULL DEFAULT true,
  orden integer NOT NULL DEFAULT 0,
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.categorias (
  id text NOT NULL,
  nombre text NOT NULL,
  tipo category_type,
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.configuracion (
  id integer NOT NULL DEFAULT 1,
  company_name text NOT NULL DEFAULT 'Mi Empresa, C.A.'::text,
  cash_register_name text NOT NULL DEFAULT 'Caja Única Principal'::text,
  exchange_rate_ves_per_usd numeric(14, 2) NOT NULL DEFAULT 54.80,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.configuracion_alertas (
  id integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  telegram_activo boolean NOT NULL DEFAULT true,
  notificar_movimientos boolean NOT NULL DEFAULT true,
  notificar_traslados boolean NOT NULL DEFAULT true,
  notificar_anulaciones boolean NOT NULL DEFAULT true,
  notificar_arqueos boolean NOT NULL DEFAULT true
);

CREATE TABLE public.configuracion_sistema (
  id integer NOT NULL DEFAULT 1,
  nombre_negocio text NOT NULL DEFAULT 'KPITAL'::text,
  subtitulo_negocio text NOT NULL DEFAULT 'Tesorería de Caja Única'::text,
  etiqueta_usd text NOT NULL DEFAULT 'Efectivo USD'::text,
  etiqueta_ves text NOT NULL DEFAULT 'Efectivo VES'::text,
  etiqueta_boveda text NOT NULL DEFAULT 'Bóveda'::text,
  boveda_en_arqueo_operador boolean NOT NULL DEFAULT true,
  operador_puede_sacar_boveda boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.monedas_tasas (
  codigo text NOT NULL,
  nombre text NOT NULL,
  simbolo text NOT NULL,
  tasa_por_usd numeric(14, 4) NOT NULL,
  es_automatica_bcv boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.movimientos (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  folio text NOT NULL DEFAULT ('MOV-'::text || lpad((nextval('movimiento_folio_seq'::regclass))::text, 5, '0'::text)),
  fecha timestamptz NOT NULL DEFAULT now(),
  tipo movement_type NOT NULL,
  direccion movement_direction NOT NULL,
  metodo payment_method,
  moneda currency_code,
  tasa_cambio numeric(14, 6) NOT NULL,
  categoria_id text NOT NULL,
  categoria_nombre text NOT NULL,
  monto numeric(14, 2) NOT NULL,
  tercero text NOT NULL,
  referencia text,
  nota text NOT NULL DEFAULT ''::text,
  estado movement_status NOT NULL DEFAULT 'ACTIVO'::movement_status,
  motivo_anulacion text,
  anulado_en timestamptz,
  anulado_por uuid,
  anulado_por_nombre text,
  arqueo_folio text,
  usuario_id uuid NOT NULL,
  usuario_nombre text NOT NULL,
  transfer_group_id uuid,
  comprobante_url text,
  casilla_id uuid NOT NULL,
  moneda_codigo text NOT NULL
);

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  nombre text NOT NULL,
  email text NOT NULL,
  rol user_role NOT NULL DEFAULT 'OPERADOR'::user_role,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  es_propietario boolean NOT NULL DEFAULT false,
  activo boolean NOT NULL DEFAULT true
);

CREATE TABLE public.system_health_logs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  fecha timestamptz NOT NULL DEFAULT now(),
  origen text NOT NULL,
  nivel text NOT NULL,
  mensaje text NOT NULL,
  detalles jsonb NOT NULL DEFAULT '{}'::jsonb,
  usuario_id uuid,
  usuario_nombre text
);

CREATE TABLE public.tasas_cambio (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  fecha timestamptz NOT NULL DEFAULT now(),
  tasa numeric(14, 4) NOT NULL,
  fuente text NOT NULL DEFAULT 'MANUAL'::text,
  usuario_id uuid,
  usuario_nombre text
);

-- 4. FUNCIONES Y RPCs
-- Function: actualizar_estado_usuario
CREATE OR REPLACE FUNCTION public.actualizar_estado_usuario(p_user_id uuid, p_activo boolean)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede activar o desactivar usuarios.'
      USING ERRCODE = '42501';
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
$function$;

-- Function: actualizar_rol_usuario
CREATE OR REPLACE FUNCTION public.actualizar_rol_usuario(p_user_id uuid, p_rol user_role)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.es_admin() THEN
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede cambiar roles.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id = auth.uid() AND p_rol <> 'ADMIN' THEN
    RAISE EXCEPTION 'No puedes quitarte el rol ADMIN a tu propia cuenta.';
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
$function$;

-- Function: anular_movimiento
CREATE OR REPLACE FUNCTION public.anular_movimiento(p_movimiento_id uuid, p_motivo text)
 RETURNS movimientos
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_profile public.profiles;
  v_updated public.movimientos;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF v_profile.id IS NULL OR v_profile.rol <> 'ADMIN' THEN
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
$function$;

-- Function: crear_usuario_admin
CREATE OR REPLACE FUNCTION public.crear_usuario_admin(p_nombre text, p_email text, p_password text, p_rol user_role DEFAULT 'OPERADOR'::user_role)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'extensions'
AS $function$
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
    RAISE EXCEPTION 'Permiso denegado: solo ADMIN puede crear usuarios.'
      USING ERRCODE = '42501';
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
    SET nombre = EXCLUDED.nombre,
        email = EXCLUDED.email,
        rol = EXCLUDED.rol,
        activo = true,
        updated_at = now()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$function$;

-- Function: enforce_movimiento_immutability
CREATE OR REPLACE FUNCTION public.enforce_movimiento_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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
$function$;

-- Function: enforce_usd_base_rate
CREATE OR REPLACE FUNCTION public.enforce_usd_base_rate()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.codigo = 'USD' THEN
    NEW.tasa_por_usd := 1.0000;
    NEW.es_automatica_bcv := false;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

-- Function: es_admin
CREATE OR REPLACE FUNCTION public.es_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND rol = 'ADMIN' AND activo = true
  );
$function$;

-- Function: es_propietario
CREATE OR REPLACE FUNCTION public.es_propietario()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND rol = 'ADMIN' AND es_propietario = true AND activo = true
  );
$function$;

-- Function: es_tecnico
CREATE OR REPLACE FUNCTION public.es_tecnico()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND rol = 'TECNICO' AND activo = true
  );
$function$;

-- Function: es_usuario_activo
CREATE OR REPLACE FUNCTION public.es_usuario_activo()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid() AND activo = true
  );
$function$;

-- Function: handle_new_user
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_nombre text;
BEGIN
  v_nombre := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'nombre'), ''),
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'usuario@kpital.local'), '@', 1)
  );

  INSERT INTO public.profiles (id, nombre, email, rol)
  VALUES (NEW.id, v_nombre, COALESCE(NEW.email, ''), 'OPERADOR')
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;

-- Function: obtener_resumen_caja
CREATE OR REPLACE FUNCTION public.obtener_resumen_caja()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

-- Function: prevent_arqueo_update
CREATE OR REPLACE FUNCTION public.prevent_arqueo_update()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Los registros de arqueo son inmutables y no pueden modificarse.'
    USING ERRCODE = '42501';
END;
$function$;

-- Function: prevent_casilla_currency_or_code_change
CREATE OR REPLACE FUNCTION public.prevent_casilla_currency_or_code_change()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF (NEW.moneda_codigo IS DISTINCT FROM OLD.moneda_codigo OR NEW.codigo IS DISTINCT FROM OLD.codigo)
     AND EXISTS (SELECT 1 FROM public.movimientos WHERE casilla_id = OLD.id) THEN
    RAISE EXCEPTION 'No se puede cambiar la moneda ni el código interno de la casilla "%" porque ya tiene movimientos asociados.', OLD.nombre
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

-- Function: prevent_casilla_delete_with_movements
CREATE OR REPLACE FUNCTION public.prevent_casilla_delete_with_movements()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.movimientos WHERE casilla_id = OLD.id) THEN
    RAISE EXCEPTION 'No se puede eliminar la casilla "%" porque tiene movimientos asociados. Desactívala cambiando activa = FALSE.', OLD.nombre
      USING ERRCODE = '42501';
  END IF;
  RETURN OLD;
END;
$function$;

-- Function: prevent_physical_delete
CREATE OR REPLACE FUNCTION public.prevent_physical_delete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  RAISE EXCEPTION 'Operación prohibida por inmutabilidad contable: no se permite DELETE en la tabla "%".', TG_TABLE_NAME
    USING ERRCODE = '42501';
END;
$function$;

-- Function: proteger_propietario_y_jerarquia
CREATE OR REPLACE FUNCTION public.proteger_propietario_y_jerarquia()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_jwt_role text := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller_id uuid := auth.uid();
  v_caller_is_owner boolean := false;
BEGIN
  -- SQL Editor (sin auth.uid()) y service_role tienen bypass administrativo de bootstrap
  IF v_jwt_role = 'service_role' OR v_caller_id IS NULL THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  -- Regla 1: Nadie puede modificar es_propietario desde la API/app
  IF TG_OP = 'UPDATE' AND (NEW.es_propietario IS DISTINCT FROM OLD.es_propietario) THEN
    RAISE EXCEPTION 'Operación prohibida: el campo es_propietario no puede modificarse desde la aplicación.'
      USING ERRCODE = '42501';
  END IF;

  -- Regla 2: El Propietario es intocable (no borrar, no cambiar rol, no desactivar)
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

  -- Si alguien intenta borrar otra cuenta desde cliente (no permitido)
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Operación prohibida: desactiva la cuenta en lugar de eliminarla.'
      USING ERRCODE = '42501';
  END IF;

  -- Regla 4: Nadie puede cambiarse su propio rol ni desactivarse a sí mismo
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

  -- Regla 3: Jerarquía — solo el Propietario puede tocar ADMIN/TECNICO o promover a esos roles
  SELECT (rol = 'ADMIN' AND es_propietario = true AND activo = true)
  INTO v_caller_is_owner
  FROM public.profiles
  WHERE id = v_caller_id;

  v_caller_is_owner := COALESCE(v_caller_is_owner, false);

  IF NOT v_caller_is_owner THEN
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
$function$;

-- Function: registrar_arqueo
CREATE OR REPLACE FUNCTION public.registrar_arqueo(p_conteos jsonb, p_desglose_billetes jsonb DEFAULT '{}'::jsonb, p_observaciones text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;

-- Function: registrar_traslado
CREATE OR REPLACE FUNCTION public.registrar_traslado(p_casilla_origen_id uuid, p_monto_origen numeric, p_casilla_destino_id uuid, p_monto_destino numeric, p_tasa numeric, p_nota text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$;


-- 5. CONSTRAINTS LIVE
ALTER TABLE public.arqueos ADD CONSTRAINT arqueos_ajustes_count_check CHECK ((ajustes_count >= 0));
ALTER TABLE public.arqueos ADD CONSTRAINT arqueos_tasa_cambio_check CHECK ((tasa_cambio > (0)::numeric));
ALTER TABLE public.arqueos ADD CONSTRAINT arqueos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES profiles(id);
ALTER TABLE public.arqueos ADD CONSTRAINT arqueos_pkey PRIMARY KEY (id);
ALTER TABLE public.arqueos ADD CONSTRAINT arqueos_folio_key UNIQUE (folio);
ALTER TABLE public.casillas ADD CONSTRAINT casillas_codigo_check CHECK ((char_length(TRIM(BOTH FROM codigo)) >= 2));
ALTER TABLE public.casillas ADD CONSTRAINT casillas_color_check CHECK ((color = ANY (ARRAY['emerald'::text, 'blue'::text, 'purple'::text, 'amber'::text, 'rose'::text, 'slate'::text])));
ALTER TABLE public.casillas ADD CONSTRAINT casillas_icono_check CHECK ((icono = ANY (ARRAY['Banknote'::text, 'Coins'::text, 'Vault'::text, 'Landmark'::text, 'CreditCard'::text, 'Wallet'::text])));
ALTER TABLE public.casillas ADD CONSTRAINT casillas_nombre_check CHECK ((char_length(TRIM(BOTH FROM nombre)) >= 2));
ALTER TABLE public.casillas ADD CONSTRAINT casillas_moneda_codigo_fkey FOREIGN KEY (moneda_codigo) REFERENCES monedas_tasas(codigo);
ALTER TABLE public.casillas ADD CONSTRAINT casillas_pkey PRIMARY KEY (id);
ALTER TABLE public.casillas ADD CONSTRAINT casillas_codigo_key UNIQUE (codigo);
ALTER TABLE public.categorias ADD CONSTRAINT categorias_nombre_check CHECK ((char_length(TRIM(BOTH FROM nombre)) >= 2));
ALTER TABLE public.categorias ADD CONSTRAINT categorias_pkey PRIMARY KEY (id);
ALTER TABLE public.categorias ADD CONSTRAINT categorias_nombre_key UNIQUE (nombre);
ALTER TABLE public.configuracion ADD CONSTRAINT configuracion_exchange_rate_ves_per_usd_check CHECK ((exchange_rate_ves_per_usd > (0)::numeric));
ALTER TABLE public.configuracion ADD CONSTRAINT configuracion_id_check CHECK ((id = 1));
ALTER TABLE public.configuracion ADD CONSTRAINT configuracion_pkey PRIMARY KEY (id);
ALTER TABLE public.configuracion_alertas ADD CONSTRAINT configuracion_alertas_id_check CHECK ((id = 1));
ALTER TABLE public.configuracion_alertas ADD CONSTRAINT configuracion_alertas_pkey PRIMARY KEY (id);
ALTER TABLE public.configuracion_sistema ADD CONSTRAINT configuracion_sistema_id_check CHECK ((id = 1));
ALTER TABLE public.configuracion_sistema ADD CONSTRAINT configuracion_sistema_pkey PRIMARY KEY (id);
ALTER TABLE public.monedas_tasas ADD CONSTRAINT monedas_tasas_codigo_check CHECK (((codigo = upper(TRIM(BOTH FROM codigo))) AND ((char_length(codigo) >= 2) AND (char_length(codigo) <= 10))));
ALTER TABLE public.monedas_tasas ADD CONSTRAINT monedas_tasas_nombre_check CHECK ((char_length(TRIM(BOTH FROM nombre)) >= 2));
ALTER TABLE public.monedas_tasas ADD CONSTRAINT monedas_tasas_simbolo_check CHECK ((char_length(TRIM(BOTH FROM simbolo)) >= 1));
ALTER TABLE public.monedas_tasas ADD CONSTRAINT monedas_tasas_tasa_por_usd_check CHECK ((tasa_por_usd > (0)::numeric));
ALTER TABLE public.monedas_tasas ADD CONSTRAINT monedas_tasas_pkey PRIMARY KEY (codigo);
ALTER TABLE public.movimientos ADD CONSTRAINT chk_anulacion_motivo CHECK (((estado = 'ACTIVO'::movement_status) OR ((motivo_anulacion IS NOT NULL) AND (char_length(TRIM(BOTH FROM motivo_anulacion)) >= 5))));
ALTER TABLE public.movimientos ADD CONSTRAINT chk_tipo_direccion CHECK ((((tipo = 'ENTRADA'::movement_type) AND (direccion = 'ENTRADA'::movement_direction)) OR ((tipo = 'SALIDA'::movement_type) AND (direccion = 'SALIDA'::movement_direction)) OR (tipo = ANY (ARRAY['AJUSTE_ARQUEO'::movement_type, 'TRASLADO'::movement_type]))));
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_monto_check CHECK ((monto > (0)::numeric));
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_tasa_cambio_check CHECK ((tasa_cambio > (0)::numeric));
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_tercero_check CHECK ((char_length(TRIM(BOTH FROM tercero)) >= 1));
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_anulado_por_fkey FOREIGN KEY (anulado_por) REFERENCES profiles(id);
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_casilla_id_fkey FOREIGN KEY (casilla_id) REFERENCES casillas(id);
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_categoria_id_fkey FOREIGN KEY (categoria_id) REFERENCES categorias(id);
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_moneda_codigo_fkey FOREIGN KEY (moneda_codigo) REFERENCES monedas_tasas(codigo);
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES profiles(id);
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_pkey PRIMARY KEY (id);
ALTER TABLE public.movimientos ADD CONSTRAINT movimientos_folio_key UNIQUE (folio);
ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_rol_valido CHECK (((rol)::text = ANY (ARRAY['OPERADOR'::text, 'ADMIN'::text, 'TECNICO'::text])));
ALTER TABLE public.profiles ADD CONSTRAINT profiles_nombre_check CHECK ((char_length(TRIM(BOTH FROM nombre)) >= 2));
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_email_key UNIQUE (email);
ALTER TABLE public.system_health_logs ADD CONSTRAINT system_health_logs_nivel_check CHECK ((nivel = ANY (ARRAY['INFO'::text, 'WARN'::text, 'ERROR'::text])));
ALTER TABLE public.system_health_logs ADD CONSTRAINT system_health_logs_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES profiles(id);
ALTER TABLE public.system_health_logs ADD CONSTRAINT system_health_logs_pkey PRIMARY KEY (id);
ALTER TABLE public.tasas_cambio ADD CONSTRAINT tasas_cambio_tasa_check CHECK ((tasa > (0)::numeric));
ALTER TABLE public.tasas_cambio ADD CONSTRAINT tasas_cambio_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES profiles(id);
ALTER TABLE public.tasas_cambio ADD CONSTRAINT tasas_cambio_pkey PRIMARY KEY (id);

-- 6. ÍNDICES LIVE
CREATE UNIQUE INDEX arqueos_folio_key ON public.arqueos USING btree (folio);
CREATE UNIQUE INDEX arqueos_pkey ON public.arqueos USING btree (id);
CREATE INDEX idx_arqueos_fecha ON public.arqueos USING btree (fecha DESC);
CREATE INDEX idx_arqueos_usuario ON public.arqueos USING btree (usuario_id);
CREATE UNIQUE INDEX casillas_codigo_key ON public.casillas USING btree (codigo);
CREATE UNIQUE INDEX casillas_pkey ON public.casillas USING btree (id);
CREATE INDEX idx_casillas_orden ON public.casillas USING btree (orden, created_at);
CREATE UNIQUE INDEX categorias_nombre_key ON public.categorias USING btree (nombre);
CREATE UNIQUE INDEX categorias_pkey ON public.categorias USING btree (id);
CREATE UNIQUE INDEX configuracion_pkey ON public.configuracion USING btree (id);
CREATE UNIQUE INDEX configuracion_alertas_pkey ON public.configuracion_alertas USING btree (id);
CREATE UNIQUE INDEX configuracion_sistema_pkey ON public.configuracion_sistema USING btree (id);
CREATE UNIQUE INDEX monedas_tasas_pkey ON public.monedas_tasas USING btree (codigo);
CREATE INDEX idx_movimientos_categoria ON public.movimientos USING btree (categoria_id);
CREATE INDEX idx_movimientos_estado_casilla ON public.movimientos USING btree (estado, casilla_id);
CREATE INDEX idx_movimientos_estado_metodo ON public.movimientos USING btree (estado, metodo);
CREATE INDEX idx_movimientos_fecha ON public.movimientos USING btree (fecha DESC);
CREATE INDEX idx_movimientos_transfer_group ON public.movimientos USING btree (transfer_group_id) WHERE (transfer_group_id IS NOT NULL);
CREATE INDEX idx_movimientos_usuario ON public.movimientos USING btree (usuario_id);
CREATE UNIQUE INDEX movimientos_folio_key ON public.movimientos USING btree (folio);
CREATE UNIQUE INDEX movimientos_pkey ON public.movimientos USING btree (id);
CREATE UNIQUE INDEX idx_profiles_single_owner ON public.profiles USING btree (es_propietario) WHERE (es_propietario = true);
CREATE UNIQUE INDEX profiles_email_key ON public.profiles USING btree (email);
CREATE UNIQUE INDEX profiles_pkey ON public.profiles USING btree (id);
CREATE INDEX idx_health_logs_fecha ON public.system_health_logs USING btree (fecha DESC);
CREATE UNIQUE INDEX system_health_logs_pkey ON public.system_health_logs USING btree (id);
CREATE INDEX idx_tasas_cambio_fecha ON public.tasas_cambio USING btree (fecha DESC);
CREATE UNIQUE INDEX tasas_cambio_pkey ON public.tasas_cambio USING btree (id);

-- 7. TRIGGERS LIVE
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();
CREATE TRIGGER trg_no_delete_arqueos BEFORE DELETE ON public.arqueos FOR EACH ROW EXECUTE FUNCTION prevent_physical_delete();
CREATE TRIGGER trg_no_update_arqueos BEFORE UPDATE ON public.arqueos FOR EACH ROW EXECUTE FUNCTION prevent_arqueo_update();
CREATE TRIGGER trg_no_delete_casillas_con_movimientos BEFORE DELETE ON public.casillas FOR EACH ROW EXECUTE FUNCTION prevent_casilla_delete_with_movements();
CREATE TRIGGER trg_protect_casilla_history BEFORE UPDATE ON public.casillas FOR EACH ROW EXECUTE FUNCTION prevent_casilla_currency_or_code_change();
CREATE TRIGGER trg_no_delete_categorias BEFORE DELETE ON public.categorias FOR EACH ROW EXECUTE FUNCTION prevent_physical_delete();
CREATE TRIGGER trg_enforce_usd_base_rate BEFORE INSERT OR UPDATE ON public.monedas_tasas FOR EACH ROW EXECUTE FUNCTION enforce_usd_base_rate();
CREATE TRIGGER trg_immutable_update_movimientos BEFORE UPDATE ON public.movimientos FOR EACH ROW EXECUTE FUNCTION enforce_movimiento_immutability();
CREATE TRIGGER trg_no_delete_movimientos BEFORE DELETE ON public.movimientos FOR EACH ROW EXECUTE FUNCTION prevent_physical_delete();
CREATE TRIGGER trg_proteger_propietario_y_jerarquia BEFORE DELETE OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION proteger_propietario_y_jerarquia();

-- 8. POLÍTICAS RLS LIVE
CREATE POLICY "arqueos_select_admin" ON public.arqueos FOR SELECT TO authenticated USING (es_admin());
CREATE POLICY "casillas_insert_admin" ON public.casillas FOR INSERT TO authenticated WITH CHECK (es_admin());
CREATE POLICY "casillas_select_auth" ON public.casillas FOR SELECT TO authenticated USING ((es_usuario_activo() AND (NOT es_tecnico())));
CREATE POLICY "casillas_update_admin" ON public.casillas FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "categorias_insert_admin" ON public.categorias FOR INSERT TO authenticated WITH CHECK (es_admin());
CREATE POLICY "categorias_select_auth" ON public.categorias FOR SELECT TO authenticated USING (((activa = true) OR es_admin()));
CREATE POLICY "categorias_update_admin" ON public.categorias FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "configuracion_select_auth" ON public.configuracion FOR SELECT TO authenticated USING (true);
CREATE POLICY "configuracion_update_admin" ON public.configuracion FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "configuracion_alertas_select_auth" ON public.configuracion_alertas FOR SELECT TO authenticated USING ((es_usuario_activo() OR es_tecnico() OR es_admin()));
CREATE POLICY "configuracion_alertas_update_admin" ON public.configuracion_alertas FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "configuracion_sistema_select_auth" ON public.configuracion_sistema FOR SELECT TO authenticated USING (true);
CREATE POLICY "configuracion_sistema_update_admin" ON public.configuracion_sistema FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "monedas_tasas_insert_admin" ON public.monedas_tasas FOR INSERT TO authenticated WITH CHECK (es_admin());
CREATE POLICY "monedas_tasas_select_auth" ON public.monedas_tasas FOR SELECT TO authenticated USING ((es_usuario_activo() AND (NOT es_tecnico())));
CREATE POLICY "monedas_tasas_update_admin" ON public.monedas_tasas FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "movimientos_insert_auth" ON public.movimientos FOR INSERT TO authenticated WITH CHECK ((es_usuario_activo() AND (NOT es_tecnico()) AND (usuario_id = auth.uid()) AND (estado = 'ACTIVO'::movement_status) AND (tipo = ANY (ARRAY['ENTRADA'::movement_type, 'SALIDA'::movement_type])) AND (EXISTS ( SELECT 1
   FROM casillas c
  WHERE ((c.id = movimientos.casilla_id) AND (c.activa = true) AND (c.moneda_codigo = movimientos.moneda_codigo) AND (es_admin() OR (movimientos.tipo <> 'SALIDA'::movement_type) OR (c.operador_puede_sacar = true)))))));
CREATE POLICY "movimientos_select_role" ON public.movimientos FOR SELECT TO authenticated USING ((es_admin() OR (es_usuario_activo() AND (NOT es_tecnico()) AND (usuario_id = auth.uid()) AND ((fecha)::date = CURRENT_DATE))));
CREATE POLICY "movimientos_update_admin" ON public.movimientos FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles FOR SELECT TO authenticated USING (((id = auth.uid()) OR es_admin()));
CREATE POLICY "profiles_update_admin" ON public.profiles FOR UPDATE TO authenticated USING (es_admin()) WITH CHECK (es_admin());
CREATE POLICY "health_logs_insert_admin_tecnico" ON public.system_health_logs FOR INSERT TO authenticated WITH CHECK ((es_admin() OR es_tecnico()));
CREATE POLICY "health_logs_select_admin_tecnico" ON public.system_health_logs FOR SELECT TO authenticated USING ((es_admin() OR es_tecnico()));
CREATE POLICY "tasas_cambio_insert_admin" ON public.tasas_cambio FOR INSERT TO authenticated WITH CHECK (es_admin());
CREATE POLICY "tasas_cambio_select_auth" ON public.tasas_cambio FOR SELECT TO authenticated USING ((es_usuario_activo() AND (NOT es_tecnico())));

-- =============================================================================
-- 9. DATOS SEMILLA BASE (Idempotentes)
-- =============================================================================
INSERT INTO public.configuracion (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.configuracion_sistema (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.configuracion_alertas (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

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

INSERT INTO public.monedas_tasas (codigo, nombre, simbolo, tasa_por_usd, es_automatica_bcv) VALUES
  ('USD', 'Dólar Estadounidense', '$',     1.0000,    false),
  ('VES', 'Bolívar Venezolano',    'Bs.',   54.8000,   true),
  ('EUR', 'Euro',                  '€',     0.9200,    false),
  ('COP', 'Peso Colombiano',       'COP $', 4200.0000, false)
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO public.casillas (
  codigo, nombre, moneda_codigo, icono, color,
  incluir_en_arqueo, usa_calculadora_billetes, operador_puede_sacar, orden, activa
) VALUES
  ('efectivo_usd', 'Efectivo USD', 'USD', 'Banknote', 'emerald', true,  true,  true, 1, true),
  ('efectivo_ves', 'Efectivo VES', 'VES', 'Coins',    'blue',    true,  true,  true, 2, true),
  ('boveda',       'Bóveda',       'USD', 'Vault',    'purple',  false, false, true, 3, true)
ON CONFLICT (codigo) DO NOTHING;

-- =============================================================================
-- 10. HABILITAR RLS, PERMISOS, STORAGE PRIVADO Y REALTIME
-- =============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion_sistema ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion_alertas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monedas_tasas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.casillas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.arqueos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasas_cambio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_health_logs ENABLE ROW LEVEL SECURITY;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, UPDATE ON public.configuracion TO authenticated;
GRANT SELECT, UPDATE ON public.configuracion_sistema TO authenticated;
GRANT SELECT, UPDATE ON public.configuracion_alertas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.categorias TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.monedas_tasas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.casillas TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.movimientos TO authenticated;
GRANT SELECT ON public.arqueos TO authenticated;
GRANT SELECT, INSERT ON public.tasas_cambio TO authenticated;
GRANT SELECT, INSERT ON public.system_health_logs TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.movimiento_folio_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.arqueo_folio_seq TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('comprobantes', 'comprobantes', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "comprobantes_select_auth" ON storage.objects;
CREATE POLICY "comprobantes_select_auth" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'comprobantes');

DROP POLICY IF EXISTS "comprobantes_insert_auth" ON storage.objects;
CREATE POLICY "comprobantes_insert_auth" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'comprobantes');

DO 
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'movimientos') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.movimientos;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'arqueos') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.arqueos;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'casillas') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.casillas;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'monedas_tasas') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.monedas_tasas;
  END IF;
END
;

-- =============================================================================
-- Para promover tu primer usuario a Administrador Principal (Propietario):
-- UPDATE public.profiles
--   SET rol = 'ADMIN', es_propietario = true
--   WHERE email = 'admin@ejemplo.com';
-- =============================================================================
