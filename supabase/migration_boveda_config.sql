-- =============================================================================
-- KPITAL · Migración Incremental: DIGITAL → BOVEDA + configuracion_sistema
-- Ejecuta este script en el SQL Editor de tu proyecto Supabase existente.
-- Es idempotente y seguro para datos ya registrados.
-- =============================================================================

-- 1. Renombrar valor de enum payment_method: 'DIGITAL' -> 'BOVEDA'
--    En PostgreSQL, RENAME VALUE migra automáticamente la columna `metodo` en `movimientos`
--    y el constraint `chk_metodo_moneda`.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'payment_method'
      AND e.enumlabel = 'DIGITAL'
  ) THEN
    ALTER TYPE public.payment_method RENAME VALUE 'DIGITAL' TO 'BOVEDA';
  END IF;
END
$$;

-- Asegurar constraint chk_metodo_moneda explícito con BOVEDA
ALTER TABLE public.movimientos
  DROP CONSTRAINT IF EXISTS chk_metodo_moneda;

ALTER TABLE public.movimientos
  ADD CONSTRAINT chk_metodo_moneda CHECK (
    (metodo = 'EFECTIVO_VES' AND moneda = 'VES') OR
    (metodo IN ('EFECTIVO_USD', 'BOVEDA') AND moneda = 'USD')
  );

-- 2. Migrar claves 'DIGITAL' -> 'BOVEDA' dentro de los JSONB históricos de `arqueos`
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables
    WHERE schemaname = 'public' AND tablename = 'arqueos'
  ) THEN
    ALTER TABLE public.arqueos DISABLE TRIGGER trg_no_update_arqueos;

    UPDATE public.arqueos
    SET
      total_esperado = CASE
        WHEN total_esperado ? 'DIGITAL'
        THEN (total_esperado - 'DIGITAL') || jsonb_build_object('BOVEDA', total_esperado -> 'DIGITAL')
        ELSE total_esperado
      END,
      total_contado = CASE
        WHEN total_contado ? 'DIGITAL'
        THEN (total_contado - 'DIGITAL') || jsonb_build_object('BOVEDA', total_contado -> 'DIGITAL')
        ELSE total_contado
      END,
      desglose_billetes = CASE
        WHEN desglose_billetes ? 'DIGITAL'
        THEN (desglose_billetes - 'DIGITAL') || jsonb_build_object('BOVEDA', desglose_billetes -> 'DIGITAL')
        ELSE desglose_billetes
      END,
      diferencias = CASE
        WHEN diferencias ? 'DIGITAL'
        THEN (diferencias - 'DIGITAL') || jsonb_build_object('BOVEDA', diferencias -> 'DIGITAL')
        ELSE diferencias
      END
    WHERE total_esperado ? 'DIGITAL'
       OR total_contado ? 'DIGITAL'
       OR desglose_billetes ? 'DIGITAL'
       OR diferencias ? 'DIGITAL';

    ALTER TABLE public.arqueos ENABLE TRIGGER trg_no_update_arqueos;
  END IF;
END
$$;

-- 3. Crear tabla global `configuracion_sistema` (White-Label + permisos de Bóveda)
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

INSERT INTO public.configuracion_sistema (
  id,
  nombre_negocio,
  subtitulo_negocio,
  etiqueta_usd,
  etiqueta_ves,
  etiqueta_boveda,
  boveda_en_arqueo_operador,
  operador_puede_sacar_boveda
)
VALUES (
  1,
  'KPITAL',
  'Tesorería de Caja Única',
  'Efectivo USD',
  'Efectivo VES',
  'Bóveda',
  true,
  true
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.configuracion_sistema ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "configuracion_sistema_select_auth" ON public.configuracion_sistema;
CREATE POLICY "configuracion_sistema_select_auth"
  ON public.configuracion_sistema FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "configuracion_sistema_update_admin" ON public.configuracion_sistema;
CREATE POLICY "configuracion_sistema_update_admin"
  ON public.configuracion_sistema FOR UPDATE TO authenticated
  USING (public.es_admin()) WITH CHECK (public.es_admin());

GRANT SELECT, UPDATE ON public.configuracion_sistema TO authenticated;

-- 4. RLS de `movimientos` respetando `operador_puede_sacar_boveda`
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

-- 5. Actualizar RPC `obtener_resumen_caja` para usar BOVEDA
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
        'method', v_method,
        'currency', v_currency,
        'nativeBalance', v_native_bal,
        'balanceInUsd', v_bal_usd,
        'todayInflowsNative', v_today_in_native,
        'todayOutflowsNative', v_today_out_native,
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

-- 6. Actualizar RPC `registrar_traslado` respetando `operador_puede_sacar_boveda`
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
  v_puede_sacar_boveda boolean := true;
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

  SELECT COALESCE(operador_puede_sacar_boveda, true)
  INTO v_puede_sacar_boveda
  FROM public.configuracion_sistema
  WHERE id = 1;

  IF v_profile.rol = 'OPERADOR' AND p_metodo_origen = 'BOVEDA' AND NOT v_puede_sacar_boveda THEN
    RAISE EXCEPTION 'Permiso denegado: el administrador desactivó las salidas de Bóveda para operadores.'
      USING ERRCODE = '42501';
  END IF;

  IF p_metodo_origen = p_metodo_destino THEN
    RAISE EXCEPTION 'El método de origen y el de destino deben ser diferentes.';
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

-- 7. Actualizar RPC `registrar_arqueo` evaluando BOVEDA y respetando `boveda_en_arqueo_operador`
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
  v_boveda_operador boolean := true;
  v_metodos_requeridos public.payment_method[];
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

  SELECT COALESCE(boveda_en_arqueo_operador, true)
  INTO v_boveda_operador
  FROM public.configuracion_sistema
  WHERE id = 1;

  IF v_profile.rol = 'OPERADOR' AND NOT v_boveda_operador THEN
    v_metodos_requeridos := ARRAY[
      'EFECTIVO_USD'::public.payment_method,
      'EFECTIVO_VES'::public.payment_method
    ];
  ELSE
    v_metodos_requeridos := ARRAY[
      'EFECTIVO_USD'::public.payment_method,
      'EFECTIVO_VES'::public.payment_method,
      'BOVEDA'::public.payment_method
    ];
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

  FOREACH v_method IN ARRAY v_metodos_requeridos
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
      INSERT INTO public.movimientos (
        fecha, tipo, direccion, metodo, moneda, tasa_cambio,
        categoria_id, categoria_nombre, monto, tercero, referencia, nota,
        estado, arqueo_folio, usuario_id, usuario_nombre
      )
      VALUES (
        v_now,
        'AJUSTE_ARQUEO',
        CASE WHEN v_diff > 0 THEN 'ENTRADA'::public.movement_direction ELSE 'SALIDA'::public.movement_direction END,
        v_method,
        v_currency,
        v_rate,
        'cat-ajuste-arqueo',
        v_cat_nombre,
        abs(v_diff),
        'Arqueo Ciego (' || v_profile.nombre || ')',
        v_folio,
        (CASE WHEN v_diff > 0 THEN 'Sobrante' ELSE 'Faltante' END) ||
          ' detectado en ' || v_folio || ' (' || v_method::text || ') · Sistema: ' ||
          v_expected::text || ' vs Contado: ' || v_counted::text,
        'ACTIVO',
        v_folio,
        v_profile.id,
        v_profile.nombre
      )
      RETURNING id, folio INTO v_adj_id, v_adj_folio;
    END IF;

    v_methods_result := v_methods_result || jsonb_build_array(
      jsonb_build_object(
        'method', v_method,
        'currency', v_currency,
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
    'id', v_arqueo_id,
    'folio', v_folio,
    'createdAt', v_now,
    'createdBy', v_profile.nombre,
    'exchangeRateVesPerUsd', v_rate,
    'methods', v_methods_result,
    'totalExpectedUsd', v_total_expected_usd,
    'totalCountedUsd', v_total_counted_usd,
    'totalDifferenceUsd', v_total_diff_usd,
    'overallStatus', v_overall_status,
    'note', COALESCE(NULLIF(trim(p_observaciones), ''), 'Arqueo ciego de caja única'),
    'adjustmentsCount', v_adj_count
  );
END;
$$;
