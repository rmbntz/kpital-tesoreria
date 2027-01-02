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
