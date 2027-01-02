import { requireSupabase } from '../lib/supabase';
import type {
  AlertSettings,
  AlertSettingsPatch,
  ArqueoDifferenceStatus,
  ArqueoItemResult,
  ArqueoRecord,
  CashFlowCategoryRow,
  CashFlowDayRow,
  CashFlowFilters,
  CashFlowReport,
  CashMovement,
  CashSummary,
  Casilla,
  CasillaColorKey,
  CasillaIconKey,
  CasillaSummary,
  Category,
  CreateArqueoInput,
  CreateCasillaInput,
  CreateMovementInput,
  CreateTransferInput,
  CurrencyRate,
  DenominationLine,
  ICashService,
  MovementFilters,
  MovementOrigin,
  MovementStatus,
  MovementType,
  SystemConfig,
  SystemConfigPatch,
  TransferResult,
  TreasurySettings,
  UpdateCasillaInput,
  UpsertCurrencyInput,
  VoidMovementInput,
} from '../types/cash';
import { resolveExchangeRateRule } from '../utils/exchangeRate';
import {
  addMoney,
  round2,
  round4,
  subMoney,
  toUsdByRate,
} from '../utils/format';

// -------------------- DB Row Types --------------------
interface DbCurrencyRow {
  codigo: string;
  nombre: string;
  simbolo: string;
  tasa_por_usd: number | string;
  es_automatica_bcv: boolean;
  updated_at: string;
}

interface DbCasillaRow {
  id: string;
  codigo: string;
  nombre: string;
  moneda_codigo: string;
  icono: CasillaIconKey;
  color: CasillaColorKey;
  incluir_en_arqueo: boolean;
  usa_calculadora_billetes: boolean;
  operador_puede_sacar: boolean;
  orden: number;
  activa: boolean;
  created_at: string;
}

interface DbMovementRow {
  id: string;
  folio: string;
  fecha: string;
  tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE_ARQUEO' | 'TRASLADO';
  direccion: 'ENTRADA' | 'SALIDA';
  casilla_id: string;
  moneda_codigo: string;
  tasa_cambio: number | string;
  categoria_id: string;
  categoria_nombre: string;
  monto: number | string;
  tercero: string;
  referencia: string | null;
  nota: string;
  estado: MovementStatus;
  motivo_anulacion: string | null;
  anulado_en: string | null;
  anulado_por_nombre: string | null;
  arqueo_folio: string | null;
  transfer_group_id: string | null;
  comprobante_url: string | null;
  usuario_id: string;
  usuario_nombre: string;
  casillas?: {
    nombre: string;
    icono: CasillaIconKey;
    color: CasillaColorKey;
  } | null;
  monedas_tasas?: {
    simbolo: string;
  } | null;
}

interface DbCategoryRow {
  id: string;
  nombre: string;
  tipo: MovementType | null;
  activa: boolean;
  created_at: string;
}

interface DbSettingsRow {
  company_name: string;
  cash_register_name: string;
  exchange_rate_ves_per_usd: number | string;
  updated_at: string;
}

interface DbArqueoRow {
  id: string;
  folio: string;
  fecha: string;
  usuario_nombre: string;
  tasa_cambio: number | string;
  total_esperado: Record<string, number | string>;
  total_contado: Record<string, number | string>;
  desglose_billetes: Record<
    string,
    {
      denominations?: DenominationLine[];
      looseAmount?: number;
      reference?: string | null;
    }
  >;
  diferencias: Record<string, number | string>;
  detalle_casillas?: Array<Partial<ArqueoItemResult> & { casillaId?: string }>;
  total_esperado_usd: number | string;
  total_contado_usd: number | string;
  total_diferencia_usd: number | string;
  estado_general: ArqueoDifferenceStatus;
  ajustes_count: number;
  observaciones: string;
}

// -------------------- Helpers --------------------
function toNum(value: number | string | null | undefined): number {
  const n = typeof value === 'string' ? Number(value) : (value ?? 0);
  return round2(Number.isFinite(n) ? n : 0);
}

function toRateNum(value: number | string | null | undefined): number {
  const n = typeof value === 'string' ? Number(value) : (value ?? 1);
  return round4(Number.isFinite(n) && n > 0 ? n : 1);
}

function defaultSymbolFor(code: string): string {
  switch (code.toUpperCase()) {
    case 'VES':
      return 'Bs.';
    case 'EUR':
      return '€';
    case 'COP':
      return 'COP $';
    default:
      return '$';
  }
}

function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || 'casilla'}_${suffix}`;
}

function formatSupabaseError(
  err: { message?: string; code?: string; details?: string },
  fallback: string
): Error {
  const msg = err?.message ?? '';
  if (err?.code === '42501' || msg.toLowerCase().includes('permission denied')) {
    return new Error(msg || 'No tienes permisos para realizar esta acción.');
  }
  if (msg) return new Error(msg);
  return new Error(fallback);
}

function mapCurrency(row: DbCurrencyRow): CurrencyRate {
  return {
    codigo: row.codigo,
    nombre: row.nombre,
    simbolo: row.simbolo,
    tasaPorUsd: toRateNum(row.tasa_por_usd),
    esAutomaticaBcv: Boolean(row.es_automatica_bcv),
    updatedAt: row.updated_at,
  };
}

function mapCasilla(row: DbCasillaRow): Casilla {
  return {
    id: row.id,
    codigo: row.codigo,
    nombre: row.nombre,
    monedaCodigo: row.moneda_codigo,
    icono: row.icono,
    color: row.color,
    incluirEnArqueo: Boolean(row.incluir_en_arqueo),
    usaCalculadoraBilletes: Boolean(row.usa_calculadora_billetes),
    operadorPuedeSacar: Boolean(row.operador_puede_sacar),
    orden: row.orden ?? 0,
    activa: Boolean(row.activa),
    createdAt: row.created_at,
  };
}

function mapMovement(row: DbMovementRow): CashMovement {
  const origin: MovementOrigin =
    row.tipo === 'AJUSTE_ARQUEO'
      ? 'AJUSTE_ARQUEO'
      : row.tipo === 'TRASLADO'
      ? 'TRASLADO'
      : 'MANUAL';

  return {
    id: row.id,
    folio: row.folio,
    type: row.direccion,
    amount: toNum(row.monto),
    casillaId: row.casilla_id,
    casillaNombre: row.casillas?.nombre ?? 'Casilla',
    casillaIcono: row.casillas?.icono,
    casillaColor: row.casillas?.color,
    currencyCode: row.moneda_codigo,
    currencySymbol: row.monedas_tasas?.simbolo ?? defaultSymbolFor(row.moneda_codigo),
    exchangeRateAtEntry: toRateNum(row.tasa_cambio),
    categoryId: row.categoria_id,
    categoryName: row.categoria_nombre,
    thirdParty: row.tercero,
    reference: row.referencia ?? undefined,
    note: row.nota,
    status: row.estado,
    origin,
    arqueoFolio: row.arqueo_folio ?? undefined,
    transferGroupId: row.transfer_group_id ?? undefined,
    receiptPath: row.comprobante_url ?? undefined,
    createdAt: row.fecha,
    createdBy: row.usuario_nombre,
    voidReason: row.motivo_anulacion ?? undefined,
    voidedAt: row.anulado_en ?? undefined,
    voidedBy: row.anulado_por_nombre ?? undefined,
  };
}

function mapCategory(row: DbCategoryRow): Category {
  return {
    id: row.id,
    name: row.nombre,
    suggestedType: row.tipo ?? undefined,
    isActive: row.activa,
    createdAt: row.created_at,
  };
}

function mapSettings(row: DbSettingsRow): TreasurySettings {
  return {
    companyName: row.company_name,
    cashRegisterName: row.cash_register_name,
    exchangeRateVesPerUsd: toNum(row.exchange_rate_ves_per_usd),
    updatedAt: row.updated_at,
  };
}

function resolveOverallArqueoStatus(items: ArqueoItemResult[]): ArqueoDifferenceStatus {
  const hasFaltante = items.some((m) => m.status === 'FALTANTE');
  const hasSobrante = items.some((m) => m.status === 'SOBRANTE');
  if (hasFaltante && hasSobrante) return 'MIXTO';
  if (hasFaltante) return 'FALTANTE';
  if (hasSobrante) return 'SOBRANTE';
  return 'CUADRADO';
}

function mapArqueo(row: DbArqueoRow): ArqueoRecord {
  const rate = toNum(row.tasa_cambio);
  let items: ArqueoItemResult[] = [];

  if (Array.isArray(row.detalle_casillas) && row.detalle_casillas.length > 0) {
    items = row.detalle_casillas.map((item) => {
      const code = item.currencyCode ?? 'USD';
      const expected = toNum(item.expectedAmount);
      const counted = toNum(item.countedAmount);
      const rawDiff = toNum(item.difference);
      const difference = Math.abs(rawDiff) < 0.01 ? 0 : rawDiff;
      return {
        casillaId: item.casillaId ?? '',
        casillaCodigo: item.casillaCodigo ?? '',
        casillaNombre: item.casillaNombre ?? 'Casilla',
        currencyCode: code,
        currencySymbol: item.currencySymbol ?? defaultSymbolFor(code),
        ratePerUsd: toRateNum(item.ratePerUsd ?? (code === 'VES' ? rate : 1)),
        expectedAmount: expected,
        countedAmount: counted,
        difference,
        expectedUsd: toNum(item.expectedUsd),
        countedUsd: toNum(item.countedUsd),
        differenceUsd: toNum(item.differenceUsd),
        status:
          difference === 0 ? 'CUADRADO' : difference > 0 ? 'SOBRANTE' : 'FALTANTE',
        denominations: item.denominations?.map((d) => ({
          denomination: d.denomination,
          count: d.count,
          subtotal: toNum(d.subtotal),
        })),
        looseAmount: item.looseAmount ? toNum(item.looseAmount) : undefined,
        reference: item.reference ?? undefined,
        adjustmentMovementId: item.adjustmentMovementId ?? undefined,
        adjustmentMovementFolio: item.adjustmentMovementFolio ?? undefined,
      };
    });
  } else {
    // Compatibilidad con arqueos históricos previos a casillas dinámicas
    const keys = Object.keys(row.total_esperado ?? {});
    items = keys.map((key) => {
      const isVes = key.includes('VES');
      const code = isVes ? 'VES' : 'USD';
      const symbol = defaultSymbolFor(code);
      const expectedAmount = toNum(row.total_esperado?.[key]);
      const countedAmount = toNum(row.total_contado?.[key]);
      const rawDiff = toNum(row.diferencias?.[key]);
      const difference = Math.abs(rawDiff) < 0.01 ? 0 : rawDiff;
      const detail = row.desglose_billetes?.[key];
      const expectedUsd = toUsdByRate(expectedAmount, code, rate);
      const countedUsd = toUsdByRate(countedAmount, code, rate);
      const diffUsd = subMoney(countedUsd, expectedUsd);
      const friendlyName =
        key === 'EFECTIVO_USD'
          ? 'Efectivo USD'
          : key === 'EFECTIVO_VES'
          ? 'Efectivo VES'
          : key === 'BOVEDA' || key === 'DIGITAL'
          ? 'Bóveda'
          : key;
      return {
        casillaId: key,
        casillaCodigo: key.toLowerCase(),
        casillaNombre: friendlyName,
        currencyCode: code,
        currencySymbol: symbol,
        ratePerUsd: isVes ? rate : 1,
        expectedAmount,
        countedAmount,
        difference,
        expectedUsd,
        countedUsd,
        differenceUsd: Math.abs(diffUsd) < 0.01 ? 0 : diffUsd,
        status:
          difference === 0 ? 'CUADRADO' : difference > 0 ? 'SOBRANTE' : 'FALTANTE',
        denominations: detail?.denominations?.map((d) => ({
          denomination: d.denomination,
          count: d.count,
          subtotal: toNum(d.subtotal),
        })),
        looseAmount: detail?.looseAmount ? toNum(detail.looseAmount) : undefined,
        reference: detail?.reference ?? undefined,
      };
    });
  }

  return {
    id: row.id,
    folio: row.folio,
    createdAt: row.fecha,
    createdBy: row.usuario_nombre,
    exchangeRateVesPerUsd: rate,
    items,
    totalExpectedUsd: toNum(row.total_esperado_usd),
    totalCountedUsd: toNum(row.total_contado_usd),
    totalDifferenceUsd: toNum(row.total_diferencia_usd),
    overallStatus: resolveOverallArqueoStatus(items),
    note: row.observaciones,
    adjustmentsCount: row.ajustes_count,
  };
}

function toLocalDateKey(isoDate: string): string {
  const d = new Date(isoDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildMaskedSummary(vesRate: number, casillas: Casilla[], currencies: CurrencyRate[]): CashSummary {
  const rateMap = new Map(currencies.map((c) => [c.codigo, c]));
  return {
    totalAvailableUsd: 0,
    todayInflowsUsd: 0,
    todayOutflowsUsd: 0,
    todayNetUsd: 0,
    casillas: casillas
      .filter((c) => c.activa)
      .map((c) => {
        const cur = rateMap.get(c.monedaCodigo);
        return {
          casillaId: c.id,
          codigo: c.codigo,
          nombre: c.nombre,
          currencyCode: c.monedaCodigo,
          currencySymbol: cur?.simbolo ?? defaultSymbolFor(c.monedaCodigo),
          ratePerUsd: cur?.tasaPorUsd ?? 1,
          icono: c.icono,
          color: c.color,
          nativeBalance: 0,
          balanceInUsd: 0,
          todayInflowsNative: 0,
          todayOutflowsNative: 0,
          activeCount: 0,
        };
      }),
    exchangeRateVesPerUsd: vesRate,
    totalActiveMovements: 0,
    totalVoidedMovements: 0,
    todayMovementsCount: 0,
    lastUpdatedAt: new Date().toISOString(),
  };
}

const MOVEMENT_SELECT =
  '*, casillas(nombre, icono, color), monedas_tasas(simbolo)';

class SupabaseCashService implements ICashService {
  private async getCurrentProfile(): Promise<{ id: string; nombre: string; rol: string }> {
    const client = requireSupabase();
    const {
      data: { user },
      error: authErr,
    } = await client.auth.getUser();
    if (authErr || !user) {
      throw new Error('Tu sesión ha expirado. Inicia sesión nuevamente.');
    }

    const { data, error } = await client
      .from('profiles')
      .select('id, nombre, rol')
      .eq('id', user.id)
      .single<{ id: string; nombre: string; rol: string }>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se encontró tu perfil de usuario.');
    }

    return data;
  }

  // -------------------- Monedas y Tasas --------------------
  async getCurrencies(): Promise<CurrencyRate[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('monedas_tasas')
      .select('*')
      .order('codigo', { ascending: true })
      .returns<DbCurrencyRow[]>();

    if (error) throw formatSupabaseError(error, 'Error al cargar monedas y tasas.');
    return (data ?? []).map(mapCurrency);
  }

  async upsertCurrency(input: UpsertCurrencyInput): Promise<CurrencyRate> {
    const client = requireSupabase();
    const codigo = input.codigo.trim().toUpperCase();
    if (!codigo || codigo.length < 2 || codigo.length > 10) {
      throw new Error('El código de moneda debe tener entre 2 y 10 caracteres (ej. EUR, COP).');
    }
    if (!Number.isFinite(input.tasaPorUsd) || input.tasaPorUsd <= 0) {
      throw new Error('La tasa por 1 USD debe ser mayor a 0.');
    }

    const { data, error } = await client
      .from('monedas_tasas')
      .upsert(
        {
          codigo,
          nombre: input.nombre.trim() || codigo,
          simbolo: input.simbolo.trim() || codigo,
          tasa_por_usd: codigo === 'USD' ? 1 : round4(input.tasaPorUsd),
          es_automatica_bcv: Boolean(input.esAutomaticaBcv),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'codigo' }
      )
      .select('*')
      .single<DbCurrencyRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo guardar la moneda.');
    }
    return mapCurrency(data);
  }

  // -------------------- Casillas Dinámicas --------------------
  async getCasillas(includeInactive: boolean = false): Promise<Casilla[]> {
    const client = requireSupabase();
    let query = client
      .from('casillas')
      .select('*')
      .order('orden', { ascending: true })
      .order('created_at', { ascending: true });

    if (!includeInactive) {
      query = query.eq('activa', true);
    }

    const { data, error } = await query.returns<DbCasillaRow[]>();
    if (error) throw formatSupabaseError(error, 'Error al cargar las casillas.');
    return (data ?? []).map(mapCasilla);
  }

  async createCasilla(input: CreateCasillaInput): Promise<Casilla> {
    const client = requireSupabase();
    const nombre = input.nombre.trim();
    if (nombre.length < 2) {
      throw new Error('El nombre de la casilla debe tener al menos 2 caracteres.');
    }

    const existing = await this.getCasillas(true);
    const nextOrder = existing.reduce((max, c) => Math.max(max, c.orden), 0) + 1;

    const { data, error } = await client
      .from('casillas')
      .insert({
        codigo: slugify(nombre),
        nombre,
        moneda_codigo: input.monedaCodigo.toUpperCase(),
        icono: input.icono,
        color: input.color,
        incluir_en_arqueo: input.incluirEnArqueo,
        usa_calculadora_billetes: input.usaCalculadoraBilletes,
        operador_puede_sacar: input.operadorPuedeSacar,
        orden: nextOrder,
        activa: true,
      })
      .select('*')
      .single<DbCasillaRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo crear la casilla.');
    }
    return mapCasilla(data);
  }

  async updateCasilla(id: string, patch: UpdateCasillaInput): Promise<Casilla> {
    const client = requireSupabase();
    const dbPatch: Record<string, unknown> = {};
    if (patch.nombre !== undefined) dbPatch.nombre = patch.nombre.trim();
    if (patch.monedaCodigo !== undefined) dbPatch.moneda_codigo = patch.monedaCodigo.toUpperCase();
    if (patch.icono !== undefined) dbPatch.icono = patch.icono;
    if (patch.color !== undefined) dbPatch.color = patch.color;
    if (patch.incluirEnArqueo !== undefined) dbPatch.incluir_en_arqueo = patch.incluirEnArqueo;
    if (patch.usaCalculadoraBilletes !== undefined) {
      dbPatch.usa_calculadora_billetes = patch.usaCalculadoraBilletes;
    }
    if (patch.operadorPuedeSacar !== undefined) {
      dbPatch.operador_puede_sacar = patch.operadorPuedeSacar;
    }
    if (patch.orden !== undefined) dbPatch.orden = patch.orden;
    if (patch.activa !== undefined) dbPatch.activa = patch.activa;

    const { data, error } = await client
      .from('casillas')
      .update(dbPatch)
      .eq('id', id)
      .select('*')
      .single<DbCasillaRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo actualizar la casilla.');
    }
    return mapCasilla(data);
  }

  async reorderCasillas(orderedIds: string[]): Promise<void> {
    const client = requireSupabase();
    await Promise.all(
      orderedIds.map((id, idx) =>
        client.from('casillas').update({ orden: idx + 1 }).eq('id', id)
      )
    );
  }

  // -------------------- Movimientos --------------------
  async getMovements(filters?: MovementFilters): Promise<CashMovement[]> {
    const client = requireSupabase();
    let query = client
      .from('movimientos')
      .select(MOVEMENT_SELECT)
      .order('fecha', { ascending: false });

    if (filters?.type && filters.type !== 'TODOS') {
      query = query.eq('direccion', filters.type);
    }
    if (filters?.casillaId && filters.casillaId !== 'TODAS') {
      query = query.eq('casilla_id', filters.casillaId);
    }
    if (filters?.categoryId && filters.categoryId !== 'TODAS') {
      query = query.eq('categoria_id', filters.categoryId);
    }
    if (filters?.status && filters.status !== 'TODOS') {
      query = query.eq('estado', filters.status);
    }
    if (filters?.dateFrom) {
      query = query.gte('fecha', `${filters.dateFrom}T00:00:00`);
    }
    if (filters?.dateTo) {
      query = query.lte('fecha', `${filters.dateTo}T23:59:59.999`);
    }

    const { data, error } = await query.returns<DbMovementRow[]>();
    if (error) throw formatSupabaseError(error, 'Error al cargar los movimientos.');

    let mapped = (data ?? []).map(mapMovement);

    if (filters?.search && filters.search.trim().length > 0) {
      const q = filters.search.trim().toLowerCase();
      mapped = mapped.filter(
        (m) =>
          m.folio.toLowerCase().includes(q) ||
          m.thirdParty.toLowerCase().includes(q) ||
          m.categoryName.toLowerCase().includes(q) ||
          m.casillaNombre.toLowerCase().includes(q) ||
          m.note.toLowerCase().includes(q) ||
          (m.reference?.toLowerCase().includes(q) ?? false) ||
          (m.voidReason?.toLowerCase().includes(q) ?? false)
      );
    }

    return mapped;
  }

  async getRecentMovements(limit: number = 10): Promise<CashMovement[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('movimientos')
      .select(MOVEMENT_SELECT)
      .order('fecha', { ascending: false })
      .limit(limit)
      .returns<DbMovementRow[]>();

    if (error) throw formatSupabaseError(error, 'Error al cargar movimientos recientes.');
    return (data ?? []).map(mapMovement);
  }

  async getMovementById(id: string): Promise<CashMovement | null> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('movimientos')
      .select(MOVEMENT_SELECT)
      .eq('id', id)
      .maybeSingle<DbMovementRow>();

    if (error) throw formatSupabaseError(error, 'Error al consultar el movimiento.');
    return data ? mapMovement(data) : null;
  }

  async createMovement(input: CreateMovementInput): Promise<CashMovement> {
    const client = requireSupabase();
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('El monto debe ser un número mayor a 0.');
    }
    const thirdParty = input.thirdParty.trim();
    if (!thirdParty) {
      throw new Error('Indica el tercero (quién entrega o recibe el dinero).');
    }

    const [profile, casillas, currencies, categoryRes] = await Promise.all([
      this.getCurrentProfile(),
      this.getCasillas(false),
      this.getCurrencies(),
      client
        .from('categorias')
        .select('id, nombre')
        .eq('id', input.categoryId)
        .single<{ id: string; nombre: string }>(),
    ]);

    if (categoryRes.error || !categoryRes.data) {
      throw new Error('La categoría seleccionada no existe o está inactiva.');
    }

    const casilla = casillas.find((c) => c.id === input.casillaId);
    if (!casilla) {
      throw new Error('La casilla seleccionada no existe o está desactivada.');
    }

    const currency = currencies.find((c) => c.codigo === casilla.monedaCodigo);
    const rate = currency?.tasaPorUsd ?? 1;

    const legacyMetodo =
      casilla.codigo === 'efectivo_usd'
        ? 'EFECTIVO_USD'
        : casilla.codigo === 'efectivo_ves'
        ? 'EFECTIVO_VES'
        : casilla.codigo === 'boveda'
        ? 'BOVEDA'
        : null;
    const legacyMoneda =
      casilla.monedaCodigo === 'USD' || casilla.monedaCodigo === 'VES'
        ? casilla.monedaCodigo
        : null;

    const { data, error } = await client
      .from('movimientos')
      .insert({
        fecha: input.createdAt ?? new Date().toISOString(),
        tipo: input.type,
        direccion: input.type,
        casilla_id: casilla.id,
        moneda_codigo: casilla.monedaCodigo,
        metodo: legacyMetodo,
        moneda: legacyMoneda,
        tasa_cambio: round2(rate > 0 ? rate : 1),
        categoria_id: categoryRes.data.id,
        categoria_nombre: categoryRes.data.nombre,
        monto: round2(input.amount),
        tercero: thirdParty,
        referencia: input.reference?.trim() || null,
        nota:
          input.note.trim() ||
          `${input.type === 'ENTRADA' ? 'Ingreso' : 'Egreso'} registrado en caja`,
        estado: 'ACTIVO',
        comprobante_url: input.receiptPath ?? null,
        usuario_id: profile.id,
        usuario_nombre: profile.nombre,
      })
      .select(MOVEMENT_SELECT)
      .single<DbMovementRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo registrar el movimiento.');
    }

    const mapped = mapMovement(data);

    // 1 alerta MOVIMIENTO (no bloqueante)
    void this.dispatchTelegramAlert('MOVIMIENTO', {
      direccion: mapped.type,
      folio: mapped.folio,
      monto: mapped.amount,
      moneda_codigo: mapped.currencyCode,
      simbolo: mapped.currencySymbol,
      casilla_nombre: mapped.casillaNombre,
      categoria: mapped.categoryName,
      tercero: mapped.thirdParty,
      nota: mapped.note,
      responsable: mapped.createdBy,
    });

    return mapped;
  }

  async voidMovement(id: string, input: VoidMovementInput): Promise<CashMovement> {
    const client = requireSupabase();
    const reason = input.reason.trim();
    if (reason.length < 5) {
      throw new Error('El motivo de anulación es obligatorio (mínimo 5 caracteres).');
    }

    const { data, error } = await client.rpc('anular_movimiento', {
      p_movimiento_id: id,
      p_motivo: reason,
    });

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo anular el movimiento.');
    }

    const reloaded = await this.getMovementById((data as DbMovementRow).id);
    const mapped = reloaded ?? mapMovement(data as DbMovementRow);

    // 1 alerta ANULACION (no bloqueante)
    void this.dispatchTelegramAlert('ANULACION', {
      codigo_movimiento: mapped.folio,
      direccion: mapped.type,
      monto: mapped.amount,
      moneda_codigo: mapped.currencyCode,
      simbolo: mapped.currencySymbol,
      casilla_nombre: mapped.casillaNombre,
      motivo: mapped.voidReason ?? reason,
      administrador: mapped.voidedBy ?? input.voidedBy ?? 'Administrador',
    });

    return mapped;
  }

  async getSummary(): Promise<CashSummary> {
    const client = requireSupabase();
    const [profile, casillas, currencies] = await Promise.all([
      this.getCurrentProfile(),
      this.getCasillas(false),
      this.getCurrencies(),
    ]);

    const vesRate =
      currencies.find((c) => c.codigo === 'VES')?.tasaPorUsd ?? 54.8;

    if (profile.rol !== 'ADMIN') {
      return buildMaskedSummary(round2(vesRate), casillas, currencies);
    }

    const { data, error } = await client.rpc('obtener_resumen_caja');
    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'Error al calcular el saldo en tiempo real.');
    }

    const raw = data as {
      totalAvailableUsd: number | string;
      todayInflowsUsd: number | string;
      todayOutflowsUsd: number | string;
      todayNetUsd: number | string;
      casillas: Array<Record<string, unknown>>;
      exchangeRateVesPerUsd: number | string;
      totalActiveMovements: number;
      totalVoidedMovements: number;
      todayMovementsCount: number;
      lastUpdatedAt: string;
    };

    const casillaSummaries: CasillaSummary[] = (raw.casillas ?? []).map((item) => ({
      casillaId: String(item.casillaId ?? ''),
      codigo: String(item.codigo ?? ''),
      nombre: String(item.nombre ?? ''),
      currencyCode: String(item.currencyCode ?? 'USD'),
      currencySymbol: String(item.currencySymbol ?? '$'),
      ratePerUsd: toRateNum(item.ratePerUsd as number | string),
      icono: (item.icono as CasillaIconKey) ?? 'Wallet',
      color: (item.color as CasillaColorKey) ?? 'emerald',
      nativeBalance: toNum(item.nativeBalance as number | string),
      balanceInUsd: toNum(item.balanceInUsd as number | string),
      todayInflowsNative: toNum(item.todayInflowsNative as number | string),
      todayOutflowsNative: toNum(item.todayOutflowsNative as number | string),
      activeCount: Number(item.activeCount ?? 0),
    }));

    return {
      totalAvailableUsd: toNum(raw.totalAvailableUsd),
      todayInflowsUsd: toNum(raw.todayInflowsUsd),
      todayOutflowsUsd: toNum(raw.todayOutflowsUsd),
      todayNetUsd: toNum(raw.todayNetUsd),
      casillas: casillaSummaries,
      exchangeRateVesPerUsd: toNum(raw.exchangeRateVesPerUsd),
      totalActiveMovements: raw.totalActiveMovements ?? 0,
      totalVoidedMovements: raw.totalVoidedMovements ?? 0,
      todayMovementsCount: raw.todayMovementsCount ?? 0,
      lastUpdatedAt: raw.lastUpdatedAt ?? new Date().toISOString(),
    };
  }

  // -------------------- Categorías --------------------
  async getCategories(): Promise<Category[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('categorias')
      .select('*')
      .order('nombre', { ascending: true })
      .returns<DbCategoryRow[]>();

    if (error) throw formatSupabaseError(error, 'Error al cargar las categorías.');
    return (data ?? []).map(mapCategory);
  }

  async createCategory(name: string, suggestedType?: MovementType): Promise<Category> {
    const client = requireSupabase();
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      throw new Error('El nombre de la categoría debe tener al menos 2 caracteres.');
    }
    const id = `cat-${slugify(trimmed)}`;

    const { data, error } = await client
      .from('categorias')
      .insert({
        id,
        nombre: trimmed,
        tipo: suggestedType ?? null,
        activa: true,
      })
      .select('*')
      .single<DbCategoryRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo crear la categoría.');
    }
    return mapCategory(data);
  }

  async updateCategory(
    id: string,
    patch: Partial<Pick<Category, 'name' | 'isActive' | 'suggestedType'>>
  ): Promise<Category> {
    const client = requireSupabase();
    const dbPatch: Record<string, unknown> = {};
    if (patch.name !== undefined) dbPatch.nombre = patch.name.trim();
    if (patch.isActive !== undefined) dbPatch.activa = patch.isActive;
    if (patch.suggestedType !== undefined) dbPatch.tipo = patch.suggestedType ?? null;

    const { data, error } = await client
      .from('categorias')
      .update(dbPatch)
      .eq('id', id)
      .select('*')
      .single<DbCategoryRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo actualizar la categoría.');
    }
    return mapCategory(data);
  }

  // -------------------- Configuración y Tasas --------------------
  async getSettings(): Promise<TreasurySettings> {
    const client = requireSupabase();
    const [cfgRes, vesRes] = await Promise.all([
      client
        .from('configuracion')
        .select('company_name, cash_register_name, exchange_rate_ves_per_usd, updated_at')
        .eq('id', 1)
        .single<DbSettingsRow>(),
      client
        .from('monedas_tasas')
        .select('tasa_por_usd, updated_at')
        .eq('codigo', 'VES')
        .maybeSingle<{ tasa_por_usd: number | string; updated_at: string }>(),
    ]);

    if (cfgRes.error || !cfgRes.data) {
      throw formatSupabaseError(cfgRes.error ?? {}, 'Error al leer la configuración de caja.');
    }
    const settings = mapSettings(cfgRes.data);
    if (vesRes.data?.tasa_por_usd) {
      settings.exchangeRateVesPerUsd = toNum(vesRes.data.tasa_por_usd);
    }
    return settings;
  }

  async updateExchangeRate(rateVesPerUsd: number, source: string = 'MANUAL'): Promise<TreasurySettings> {
    const client = requireSupabase();
    if (!Number.isFinite(rateVesPerUsd) || rateVesPerUsd <= 0) {
      throw new Error('La tasa de cambio debe ser un valor mayor a 0.');
    }

    const rounded2 = round2(rateVesPerUsd);
    const rounded4 = round4(rateVesPerUsd);

    const [cfgRes] = await Promise.all([
      client
        .from('configuracion')
        .update({
          exchange_rate_ves_per_usd: rounded2,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1)
        .select('company_name, cash_register_name, exchange_rate_ves_per_usd, updated_at')
        .single<DbSettingsRow>(),
      client
        .from('monedas_tasas')
        .update({
          tasa_por_usd: rounded4,
          updated_at: new Date().toISOString(),
        })
        .eq('codigo', 'VES'),
    ]);

    if (cfgRes.error || !cfgRes.data) {
      throw formatSupabaseError(cfgRes.error ?? {}, 'No se pudo actualizar la tasa de cambio.');
    }

    try {
      const profile = await this.getCurrentProfile();
      await client.from('tasas_cambio').insert({
        tasa: rounded4,
        fuente: source,
        usuario_id: profile.id,
        usuario_nombre: profile.nombre,
      });
    } catch {
      // Historial no bloqueante
    }

    return mapSettings(cfgRes.data);
  }

  async getSystemConfig(): Promise<SystemConfig> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('configuracion_sistema')
      .select('nombre_negocio, subtitulo_negocio, updated_at')
      .eq('id', 1)
      .maybeSingle<{
        nombre_negocio: string;
        subtitulo_negocio: string;
        updated_at: string;
      }>();

    if (error || !data) {
      return {
        nombreNegocio: 'KPITAL',
        subtituloNegocio: 'Tesorería de Caja Única',
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      nombreNegocio: data.nombre_negocio || 'KPITAL',
      subtituloNegocio: data.subtitulo_negocio || 'Tesorería de Caja Única',
      updatedAt: data.updated_at,
    };
  }

  async updateSystemConfig(patch: SystemConfigPatch): Promise<SystemConfig> {
    const client = requireSupabase();
    const dbPatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.nombreNegocio !== undefined) {
      dbPatch.nombre_negocio = patch.nombreNegocio.trim() || 'KPITAL';
    }
    if (patch.subtituloNegocio !== undefined) {
      dbPatch.subtitulo_negocio = patch.subtituloNegocio.trim() || 'Tesorería de Caja Única';
    }

    const { data, error } = await client
      .from('configuracion_sistema')
      .update(dbPatch)
      .eq('id', 1)
      .select('nombre_negocio, subtitulo_negocio, updated_at')
      .single<{
        nombre_negocio: string;
        subtitulo_negocio: string;
        updated_at: string;
      }>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo guardar la configuración del sistema.');
    }

    return {
      nombreNegocio: data.nombre_negocio,
      subtituloNegocio: data.subtitulo_negocio,
      updatedAt: data.updated_at,
    };
  }

  // -------------------- Canjes / Traslados --------------------
  async createTransfer(input: CreateTransferInput): Promise<TransferResult> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('registrar_traslado', {
      p_casilla_origen_id: input.fromCasillaId,
      p_monto_origen: round2(input.fromAmount),
      p_casilla_destino_id: input.toCasillaId,
      p_monto_destino: round2(input.toAmount),
      p_tasa: round4(input.exchangeRate),
      p_nota: input.note?.trim() || '',
    });

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo registrar el canje / traslado.');
    }

    const raw = data as {
      transferGroupId: string;
      reference: string;
      salida: DbMovementRow;
      entrada: DbMovementRow;
    };

    const [outLoaded, inLoaded] = await Promise.all([
      this.getMovementById(raw.salida.id),
      this.getMovementById(raw.entrada.id),
    ]);

    const result: TransferResult = {
      transferGroupId: raw.transferGroupId,
      reference: raw.reference,
      outflow: outLoaded ?? mapMovement(raw.salida),
      inflow: inLoaded ?? mapMovement(raw.entrada),
    };

    // Determinar par base/cotizado legible para la alerta de Telegram
    const currencies = await this.getCurrencies().catch(() => []);
    const fromRate =
      currencies.find((c) => c.codigo === result.outflow.currencyCode)?.tasaPorUsd ?? 1;
    const toRate =
      currencies.find((c) => c.codigo === result.inflow.currencyCode)?.tasaPorUsd ?? 1;
    const rateRule = resolveExchangeRateRule({
      fromCode: result.outflow.currencyCode,
      fromSymbol: result.outflow.currencySymbol,
      fromRatePerUsd: fromRate,
      toCode: result.inflow.currencyCode,
      toSymbol: result.inflow.currencySymbol,
      toRatePerUsd: toRate,
    });

    // CERO REDUNDANCIA: 1 sola alerta TRASLADO
    void this.dispatchTelegramAlert('TRASLADO', {
      referencia: result.reference,
      monto_origen: result.outflow.amount,
      moneda_origen: result.outflow.currencyCode,
      simbolo_origen: result.outflow.currencySymbol,
      casilla_origen_nombre: result.outflow.casillaNombre,
      monto_destino: result.inflow.amount,
      moneda_destino: result.inflow.currencyCode,
      simbolo_destino: result.inflow.currencySymbol,
      casilla_destino_nombre: result.inflow.casillaNombre,
      tasa: round4(input.exchangeRate),
      tasa_base_codigo: rateRule.baseCode,
      tasa_quote_codigo: rateRule.quoteCode,
      nota: input.note?.trim() || '',
      responsable: result.outflow.createdBy,
    });

    return result;
  }

  // -------------------- Comprobantes --------------------
  async uploadReceipt(blob: Blob, contentType: string, extension: string): Promise<string> {
    const client = requireSupabase();
    const now = new Date();
    const folder = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const unique =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const path = `${folder}/${unique}.${extension}`;

    const { error } = await client.storage
      .from('comprobantes')
      .upload(path, blob, { contentType, upsert: false });

    if (error) {
      throw formatSupabaseError(error, 'No se pudo subir el comprobante.');
    }
    return path;
  }

  async getReceiptSignedUrl(path: string): Promise<string> {
    const client = requireSupabase();
    const { data, error } = await client.storage
      .from('comprobantes')
      .createSignedUrl(path, 60 * 10);

    if (error || !data?.signedUrl) {
      throw formatSupabaseError(error ?? {}, 'No se pudo obtener la vista previa del comprobante.');
    }
    return data.signedUrl;
  }

  // -------------------- Alertas Telegram --------------------
  async getAlertSettings(): Promise<AlertSettings> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('configuracion_alertas')
      .select(
        'telegram_activo, notificar_movimientos, notificar_traslados, notificar_anulaciones, notificar_arqueos, updated_at'
      )
      .eq('id', 1)
      .maybeSingle<{
        telegram_activo: boolean;
        notificar_movimientos: boolean;
        notificar_traslados: boolean;
        notificar_anulaciones: boolean;
        notificar_arqueos: boolean;
        updated_at: string;
      }>();

    if (error || !data) {
      return {
        telegramEnabled: true,
        notifyMovements: true,
        notifyTransfers: true,
        notifyVoids: true,
        notifyArqueos: true,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      telegramEnabled: Boolean(data.telegram_activo),
      notifyMovements: Boolean(data.notificar_movimientos),
      notifyTransfers: Boolean(data.notificar_traslados),
      notifyVoids: Boolean(data.notificar_anulaciones),
      notifyArqueos: Boolean(data.notificar_arqueos),
      updatedAt: data.updated_at,
    };
  }

  async updateAlertSettings(patch: AlertSettingsPatch): Promise<AlertSettings> {
    const client = requireSupabase();
    const dbPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.telegramEnabled !== undefined) dbPatch.telegram_activo = patch.telegramEnabled;
    if (patch.notifyMovements !== undefined) dbPatch.notificar_movimientos = patch.notifyMovements;
    if (patch.notifyTransfers !== undefined) dbPatch.notificar_traslados = patch.notifyTransfers;
    if (patch.notifyVoids !== undefined) dbPatch.notificar_anulaciones = patch.notifyVoids;
    if (patch.notifyArqueos !== undefined) dbPatch.notificar_arqueos = patch.notifyArqueos;

    const { data, error } = await client
      .from('configuracion_alertas')
      .update(dbPatch)
      .eq('id', 1)
      .select(
        'telegram_activo, notificar_movimientos, notificar_traslados, notificar_anulaciones, notificar_arqueos, updated_at'
      )
      .single<{
        telegram_activo: boolean;
        notificar_movimientos: boolean;
        notificar_traslados: boolean;
        notificar_anulaciones: boolean;
        notificar_arqueos: boolean;
        updated_at: string;
      }>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo actualizar la configuración de alertas.');
    }

    return {
      telegramEnabled: Boolean(data.telegram_activo),
      notifyMovements: Boolean(data.notificar_movimientos),
      notifyTransfers: Boolean(data.notificar_traslados),
      notifyVoids: Boolean(data.notificar_anulaciones),
      notifyArqueos: Boolean(data.notificar_arqueos),
      updatedAt: data.updated_at,
    };
  }

  private async dispatchTelegramAlert(
    tipo: 'MOVIMIENTO' | 'TRASLADO' | 'ANULACION' | 'ARQUEO',
    payload: Record<string, unknown>
  ): Promise<void> {
    try {
      const settings = await this.getAlertSettings();
      if (!settings.telegramEnabled) return;

      const enabledByType: Record<typeof tipo, boolean> = {
        MOVIMIENTO: settings.notifyMovements,
        TRASLADO: settings.notifyTransfers,
        ANULACION: settings.notifyVoids,
        ARQUEO: settings.notifyArqueos,
      };
      if (!enabledByType[tipo]) return;

      const client = requireSupabase();
      const { data, error } = await client.functions.invoke('telegram-alert', {
        body: { tipo, ...payload },
      });

      const failed = Boolean(error) || Boolean(data && (data as { ok?: boolean }).ok === false);
      if (failed) {
        const message =
          error?.message ||
          (data as { error?: string })?.error ||
          `Error enviando alerta Telegram (${tipo})`;
        console.error('Error al invocar telegram-alert:', message);
        void this.logTelegramError(tipo, message);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('Fallo silencioso al enviar alerta a Telegram:', message);
      void this.logTelegramError(tipo, message);
    }
  }

  private async logTelegramError(tipo: string, message: string): Promise<void> {
    try {
      const client = requireSupabase();
      await client.from('system_health_logs').insert({
        origen: 'TELEGRAM_ALERT',
        nivel: 'ERROR',
        mensaje: `Fallo al enviar alerta ${tipo}: ${message}`,
        detalles: { tipo },
      });
    } catch {
      // Silencio
    }
  }

  // -------------------- Arqueos --------------------
  async getArqueos(): Promise<ArqueoRecord[]> {
    const client = requireSupabase();
    const profile = await this.getCurrentProfile();
    if (profile.rol !== 'ADMIN') return [];

    const { data, error } = await client
      .from('arqueos')
      .select('*')
      .order('fecha', { ascending: false })
      .returns<DbArqueoRow[]>();

    if (error) throw formatSupabaseError(error, 'Error al cargar el historial de arqueos.');
    return (data ?? []).map(mapArqueo);
  }

  async getArqueoById(id: string): Promise<ArqueoRecord | null> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('arqueos')
      .select('*')
      .eq('id', id)
      .maybeSingle<DbArqueoRow>();

    if (error) throw formatSupabaseError(error, 'Error al consultar el arqueo.');
    return data ? mapArqueo(data) : null;
  }

  async createArqueo(input: CreateArqueoInput): Promise<ArqueoRecord> {
    const client = requireSupabase();

    const pConteos: Record<string, number> = {};
    const pDesglose: Record<string, unknown> = {};

    for (const item of input.items) {
      pConteos[item.casillaId] = round2(item.countedAmount);
      pDesglose[item.casillaId] = {
        denominations: (item.denominations ?? [])
          .filter((d) => d.count > 0)
          .map((d) => ({
            denomination: d.denomination,
            count: Math.max(0, Math.floor(d.count)),
            subtotal: round2(d.count * d.denomination),
          })),
        looseAmount: round2(item.looseAmount ?? 0),
        reference: item.reference?.trim() || null,
      };
    }

    const { data, error } = await client.rpc('registrar_arqueo', {
      p_conteos: pConteos,
      p_desglose_billetes: pDesglose,
      p_observaciones: input.note?.trim() || '',
    });

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo registrar el arqueo.');
    }

    const raw = data as ArqueoRecord;
    const record: ArqueoRecord = {
      ...raw,
      exchangeRateVesPerUsd: toNum(raw.exchangeRateVesPerUsd),
      totalExpectedUsd: toNum(raw.totalExpectedUsd),
      totalCountedUsd: toNum(raw.totalCountedUsd),
      totalDifferenceUsd: toNum(raw.totalDifferenceUsd),
      items: (raw.items ?? []).map((m) => ({
        ...m,
        expectedAmount: toNum(m.expectedAmount),
        countedAmount: toNum(m.countedAmount),
        difference: toNum(m.difference),
        expectedUsd: toNum(m.expectedUsd),
        countedUsd: toNum(m.countedUsd),
        differenceUsd: toNum(m.differenceUsd),
        ratePerUsd: toRateNum(m.ratePerUsd),
      })),
    };

    // CERO REDUNDANCIA: 1 sola alerta ARQUEO
    void this.dispatchTelegramAlert('ARQUEO', {
      codigo_arqueo: record.folio,
      responsable: record.createdBy,
      estado: record.overallStatus,
      total_esperado_usd: round2(record.totalExpectedUsd),
      total_contado_usd: round2(record.totalCountedUsd),
      diferencia_usd: round2(record.totalDifferenceUsd),
      ajustes_count: record.adjustmentsCount,
      resumen_casillas: record.items.map((m) => ({
        casilla_nombre: m.casillaNombre,
        simbolo: m.currencySymbol,
        moneda_codigo: m.currencyCode,
        expected: round2(m.expectedAmount),
        counted: round2(m.countedAmount),
        difference: round2(m.difference),
        status: m.status,
        adjustmentFolio: m.adjustmentMovementFolio,
      })),
    });

    return record;
  }

  // -------------------- Reportes --------------------
  async getCashFlowReport(filters: CashFlowFilters): Promise<CashFlowReport> {
    const [settings, casillas, rawMovements] = await Promise.all([
      this.getSettings(),
      this.getCasillas(true),
      this.getMovements({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        categoryId: filters.categoryId,
        casillaId: filters.casillaId,
        status: 'ACTIVO',
      }),
    ]);

    const movements = rawMovements.filter((m) => m.origin !== 'TRASLADO');
    const rate = round2(settings.exchangeRateVesPerUsd);
    const dayMap = new Map<string, CashFlowDayRow>();
    const catMap = new Map<string, CashFlowCategoryRow>();

    let totalInflowsUsd = 0;
    let totalOutflowsUsd = 0;
    let totalInflowsNative = 0;
    let totalOutflowsNative = 0;

    for (const m of movements) {
      const usdVal = toUsdByRate(m.amount, m.currencyCode, m.exchangeRateAtEntry || 1);
      const dateKey = toLocalDateKey(m.createdAt);

      if (!dayMap.has(dateKey)) {
        const [y, mo, d] = dateKey.split('-').map(Number);
        const label = new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: 'short' }).format(
          new Date(y, (mo || 1) - 1, d || 1)
        );
        dayMap.set(dateKey, { dateKey, label, inflowsUsd: 0, outflowsUsd: 0, netUsd: 0, count: 0 });
      }
      const dayRow = dayMap.get(dateKey)!;
      dayRow.count += 1;

      if (!catMap.has(m.categoryId)) {
        catMap.set(m.categoryId, {
          categoryId: m.categoryId,
          categoryName: m.categoryName,
          inflowsUsd: 0,
          outflowsUsd: 0,
          netUsd: 0,
          count: 0,
        });
      }
      const catRow = catMap.get(m.categoryId)!;
      catRow.count += 1;

      if (m.type === 'ENTRADA') {
        totalInflowsUsd = addMoney(totalInflowsUsd, usdVal);
        totalInflowsNative = addMoney(totalInflowsNative, m.amount);
        dayRow.inflowsUsd = addMoney(dayRow.inflowsUsd, usdVal);
        catRow.inflowsUsd = addMoney(catRow.inflowsUsd, usdVal);
      } else {
        totalOutflowsUsd = addMoney(totalOutflowsUsd, usdVal);
        totalOutflowsNative = addMoney(totalOutflowsNative, m.amount);
        dayRow.outflowsUsd = addMoney(dayRow.outflowsUsd, usdVal);
        catRow.outflowsUsd = addMoney(catRow.outflowsUsd, usdVal);
      }
    }

    const days = Array.from(dayMap.values())
      .map((d) => ({ ...d, netUsd: subMoney(d.inflowsUsd, d.outflowsUsd) }))
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

    const byCategory = Array.from(catMap.values())
      .map((c) => ({ ...c, netUsd: subMoney(c.inflowsUsd, c.outflowsUsd) }))
      .sort((a, b) => b.inflowsUsd + b.outflowsUsd - (a.inflowsUsd + a.outflowsUsd));

    const singleCasilla =
      filters.casillaId && filters.casillaId !== 'TODAS'
        ? casillas.find((c) => c.id === filters.casillaId)
        : undefined;

    return {
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      exchangeRateVesPerUsd: rate,
      totalInflowsUsd: round2(totalInflowsUsd),
      totalOutflowsUsd: round2(totalOutflowsUsd),
      netUsd: subMoney(totalInflowsUsd, totalOutflowsUsd),
      filteredCasillaId: singleCasilla?.id,
      filteredCasillaNombre: singleCasilla?.nombre,
      filteredCurrencyCode: singleCasilla?.monedaCodigo,
      filteredCurrencySymbol: singleCasilla
        ? defaultSymbolFor(singleCasilla.monedaCodigo)
        : undefined,
      totalInflowsNative: singleCasilla ? round2(totalInflowsNative) : undefined,
      totalOutflowsNative: singleCasilla ? round2(totalOutflowsNative) : undefined,
      netNative: singleCasilla ? subMoney(totalInflowsNative, totalOutflowsNative) : undefined,
      totalMovements: movements.length,
      days,
      byCategory,
    };
  }
}

export const cashService: ICashService = new SupabaseCashService();
