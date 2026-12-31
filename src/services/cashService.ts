import { requireSupabase } from '../lib/supabase';
import type {
  AlertSettings,
  AlertSettingsPatch,
  ArqueoDifferenceStatus,
  ArqueoMethodResult,
  ArqueoRecord,
  CashFlowCategoryRow,
  CashFlowDayRow,
  CashFlowFilters,
  CashFlowReport,
  CashMovement,
  CashSummary,
  Category,
  CreateArqueoInput,
  CreateMovementInput,
  CreateTransferInput,
  CurrencyCode,
  DenominationLine,
  ICashService,
  MethodBreakdown,
  MovementFilters,
  MovementOrigin,
  MovementStatus,
  MovementType,
  PaymentMethod,
  SystemConfig,
  SystemConfigPatch,
  TransferResult,
  TreasurySettings,
  VoidMovementInput,
} from '../types/cash';
import { PAYMENT_METHODS_ORDER } from '../types/cash';
import {
  addMoney,
  round2,
  subMoney,
  toUsdEquivalent,
} from '../utils/format';

export type {
  ArqueoDifferenceStatus,
  ArqueoMethodInput,
  ArqueoMethodResult,
  ArqueoRecord,
  CashFlowCategoryRow,
  CashFlowDayRow,
  CashFlowFilters,
  CashFlowReport,
  CashMovement,
  CashSummary,
  Category,
  CreateArqueoInput,
  CreateMovementInput,
  DenominationLine,
  ICashService,
  MethodBreakdown,
  MovementFilters,
  MovementOrigin,
  MovementStatus,
  MovementType,
  PaymentMethod,
  TreasurySettings,
  VoidMovementInput,
} from '../types/cash';

// -------------------- DB Row Types --------------------
interface DbMovementRow {
  id: string;
  folio: string;
  fecha: string;
  tipo: 'ENTRADA' | 'SALIDA' | 'AJUSTE_ARQUEO' | 'TRASLADO';
  direccion: 'ENTRADA' | 'SALIDA';
  metodo: PaymentMethod;
  moneda: CurrencyCode;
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
  total_esperado: Record<PaymentMethod, number | string>;
  total_contado: Record<PaymentMethod, number | string>;
  desglose_billetes: Record<
    PaymentMethod,
    {
      denominations?: DenominationLine[];
      looseAmount?: number;
      reference?: string | null;
    }
  >;
  diferencias: Record<PaymentMethod, number | string>;
  total_esperado_usd: number | string;
  total_contado_usd: number | string;
  total_diferencia_usd: number | string;
  estado_general: ArqueoDifferenceStatus;
  ajustes_count: number;
  observaciones: string;
}

// -------------------- Mappers --------------------
function toNum(value: number | string | null | undefined): number {
  const n = typeof value === 'string' ? Number(value) : (value ?? 0);
  return round2(Number.isFinite(n) ? n : 0);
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
    method: row.metodo,
    currency: row.moneda,
    exchangeRateAtEntry: toNum(row.tasa_cambio),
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

function resolveOverallArqueoStatus(
  methods: ArqueoMethodResult[]
): ArqueoDifferenceStatus {
  const hasFaltante = methods.some((m) => m.status === 'FALTANTE');
  const hasSobrante = methods.some((m) => m.status === 'SOBRANTE');
  if (hasFaltante && hasSobrante) return 'MIXTO';
  if (hasFaltante) return 'FALTANTE';
  if (hasSobrante) return 'SOBRANTE';
  return 'CUADRADO';
}

function mapArqueo(row: DbArqueoRow): ArqueoRecord {
  const rate = toNum(row.tasa_cambio);
  const methods: ArqueoMethodResult[] = PAYMENT_METHODS_ORDER.map((method) => {
    const currency: CurrencyCode = method === 'EFECTIVO_VES' ? 'VES' : 'USD';
    const expectedAmount = toNum(row.total_esperado?.[method]);
    const countedAmount = toNum(row.total_contado?.[method]);
    const rawDiff = toNum(row.diferencias?.[method]);
    const difference = Math.abs(rawDiff) < 0.01 ? 0 : rawDiff;
    const detail = row.desglose_billetes?.[method];

    const expectedUsd = toUsdEquivalent(expectedAmount, currency, rate);
    const countedUsd = toUsdEquivalent(countedAmount, currency, rate);
    const diffUsd = subMoney(countedUsd, expectedUsd);

    return {
      method,
      currency,
      expectedAmount,
      countedAmount,
      difference,
      expectedUsd,
      countedUsd,
      differenceUsd: Math.abs(diffUsd) < 0.01 ? 0 : diffUsd,
      status:
        difference === 0
          ? 'CUADRADO'
          : difference > 0
          ? 'SOBRANTE'
          : 'FALTANTE',
      denominations: detail?.denominations?.map((d) => ({
        denomination: d.denomination,
        count: d.count,
        subtotal: toNum(d.subtotal),
      })),
      looseAmount: detail?.looseAmount ? toNum(detail.looseAmount) : undefined,
      reference: detail?.reference ?? undefined,
    };
  });

  return {
    id: row.id,
    folio: row.folio,
    createdAt: row.fecha,
    createdBy: row.usuario_nombre,
    exchangeRateVesPerUsd: rate,
    methods,
    totalExpectedUsd: toNum(row.total_esperado_usd),
    totalCountedUsd: toNum(row.total_contado_usd),
    totalDifferenceUsd: toNum(row.total_diferencia_usd),
    overallStatus: resolveOverallArqueoStatus(methods),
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

function formatDayLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
  }).format(dt);
}

function buildMaskedSummary(rate: number): CashSummary {
  const breakdown = {} as Record<PaymentMethod, MethodBreakdown>;
  for (const method of PAYMENT_METHODS_ORDER) {
    breakdown[method] = {
      method,
      currency: method === 'EFECTIVO_VES' ? 'VES' : 'USD',
      nativeBalance: 0,
      balanceInUsd: 0,
      todayInflowsNative: 0,
      todayOutflowsNative: 0,
      activeCount: 0,
    };
  }
  return {
    totalAvailableUsd: 0,
    todayInflowsUsd: 0,
    todayOutflowsUsd: 0,
    todayNetUsd: 0,
    breakdown,
    exchangeRateVesPerUsd: rate,
    totalActiveMovements: 0,
    totalVoidedMovements: 0,
    todayMovementsCount: 0,
    lastUpdatedAt: new Date().toISOString(),
  };
}

function generateCategorySlug(name: string): string {
  const clean = name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const suffix = Math.random().toString(36).slice(2, 6);
  return `cat-${clean || 'custom'}-${suffix}`;
}

function formatSupabaseError(error: { message?: string; code?: string }, fallback: string): Error {
  if (error.code === '42501') {
    return new Error(error.message || 'No tienes permisos para realizar esta acción.');
  }
  return new Error(error.message || fallback);
}

/**
 * Implementación Supabase / PostgreSQL de ICashService.
 *
 * - Todos los montos se almacenan como NUMERIC(14, 2) en PostgreSQL.
 * - La seguridad real se aplica con Row Level Security (RLS).
 * - Los arqueos se ejecutan en una sola transacción ACID mediante la RPC `registrar_arqueo`.
 * - NO existe ningún método DELETE (bloqueado también por trigger en BD).
 */
class SupabaseCashService implements ICashService {
  private async getCurrentProfile() {
    const client = requireSupabase();
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser();
    if (authError || !user) {
      throw new Error('Sesión no válida. Inicia sesión nuevamente.');
    }
    const { data: profile, error } = await client
      .from('profiles')
      .select('id, nombre, rol')
      .eq('id', user.id)
      .single<{ id: string; nombre: string; rol: 'ADMIN' | 'OPERADOR' }>();

    if (error || !profile) {
      throw new Error('No se encontró el perfil del usuario autenticado.');
    }
    return profile;
  }

  async getMovements(filters?: MovementFilters): Promise<CashMovement[]> {
    const client = requireSupabase();
    let query = client
      .from('movimientos')
      .select('*')
      .order('fecha', { ascending: false });

    if (filters?.type && filters.type !== 'TODOS') {
      query = query.eq('direccion', filters.type);
    }

    if (filters?.method && filters.method !== 'TODOS') {
      query = query.eq('metodo', filters.method);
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
      .select('*')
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
      .select('*')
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

    const [profile, settings, categoryRes] = await Promise.all([
      this.getCurrentProfile(),
      this.getSettings(),
      client
        .from('categorias')
        .select('id, nombre')
        .eq('id', input.categoryId)
        .single<{ id: string; nombre: string }>(),
    ]);

    if (categoryRes.error || !categoryRes.data) {
      throw new Error('La categoría seleccionada no existe o está inactiva.');
    }

    const currency: CurrencyCode = input.method === 'EFECTIVO_VES' ? 'VES' : 'USD';

    const { data, error } = await client
      .from('movimientos')
      .insert({
        fecha: input.createdAt ?? new Date().toISOString(),
        tipo: input.type,
        direccion: input.type,
        metodo: input.method,
        moneda: currency,
        tasa_cambio: round2(settings.exchangeRateVesPerUsd),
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
      .select('*')
      .single<DbMovementRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo registrar el movimiento.');
    }

    const mapped = mapMovement(data);

    // 1 alerta MOVIMIENTO (solo entradas/salidas manuales, no bloqueante)
    void this.dispatchTelegramAlert('MOVIMIENTO', {
      direccion: mapped.type,
      folio: mapped.folio,
      monto: mapped.amount,
      moneda: mapped.currency,
      metodo: mapped.method,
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

    const mapped = mapMovement(data as DbMovementRow);

    // 1 alerta ANULACION (no bloqueante)
    void this.dispatchTelegramAlert('ANULACION', {
      codigo_movimiento: mapped.folio,
      direccion: mapped.type,
      monto: mapped.amount,
      moneda: mapped.currency,
      metodo: mapped.method,
      motivo: mapped.voidReason ?? reason,
      administrador: mapped.voidedBy ?? input.voidedBy ?? 'Administrador',
    });

    return mapped;
  }

  async getSummary(): Promise<CashSummary> {
    const client = requireSupabase();
    const [profile, settings] = await Promise.all([
      this.getCurrentProfile(),
      this.getSettings(),
    ]);

    // OPERADOR nunca consulta el saldo total antes de arquear (también bloqueado en RPC)
    if (profile.rol !== 'ADMIN') {
      return buildMaskedSummary(settings.exchangeRateVesPerUsd);
    }

    const { data, error } = await client.rpc('obtener_resumen_caja');
    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'Error al calcular el saldo en tiempo real.');
    }

    const raw = data as CashSummary;
    const breakdown = {} as Record<PaymentMethod, MethodBreakdown>;
    for (const method of PAYMENT_METHODS_ORDER) {
      const b = raw.breakdown[method];
      breakdown[method] = {
        method,
        currency: b.currency,
        nativeBalance: toNum(b.nativeBalance),
        balanceInUsd: toNum(b.balanceInUsd),
        todayInflowsNative: toNum(b.todayInflowsNative),
        todayOutflowsNative: toNum(b.todayOutflowsNative),
        activeCount: Number(b.activeCount ?? 0),
      };
    }

    return {
      totalAvailableUsd: toNum(raw.totalAvailableUsd),
      todayInflowsUsd: toNum(raw.todayInflowsUsd),
      todayOutflowsUsd: toNum(raw.todayOutflowsUsd),
      todayNetUsd: toNum(raw.todayNetUsd),
      breakdown,
      exchangeRateVesPerUsd: toNum(raw.exchangeRateVesPerUsd),
      totalActiveMovements: Number(raw.totalActiveMovements ?? 0),
      totalVoidedMovements: Number(raw.totalVoidedMovements ?? 0),
      todayMovementsCount: Number(raw.todayMovementsCount ?? 0),
      lastUpdatedAt: raw.lastUpdatedAt,
    };
  }

  async getCategories(): Promise<Category[]> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('categorias')
      .select('*')
      .order('created_at', { ascending: true })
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

    const { data, error } = await client
      .from('categorias')
      .insert({
        id: generateCategorySlug(trimmed),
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
    const payload: Record<string, unknown> = {};
    if (patch.name !== undefined) payload.nombre = patch.name.trim();
    if (patch.isActive !== undefined) payload.activa = patch.isActive;
    if (patch.suggestedType !== undefined) payload.tipo = patch.suggestedType;

    const { data, error } = await client
      .from('categorias')
      .update(payload)
      .eq('id', id)
      .select('*')
      .single<DbCategoryRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo actualizar la categoría.');
    }

    return mapCategory(data);
  }

  async getSettings(): Promise<TreasurySettings> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('configuracion')
      .select('company_name, cash_register_name, exchange_rate_ves_per_usd, updated_at')
      .eq('id', 1)
      .single<DbSettingsRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'Error al cargar la configuración.');
    }

    return mapSettings(data);
  }

  async updateExchangeRate(rateVesPerUsd: number, source: string = 'MANUAL'): Promise<TreasurySettings> {
    const client = requireSupabase();
    if (!Number.isFinite(rateVesPerUsd) || rateVesPerUsd <= 0) {
      throw new Error('La tasa de cambio debe ser un valor mayor a 0.');
    }

    const rounded = round2(rateVesPerUsd);
    const { data, error } = await client
      .from('configuracion')
      .update({
        exchange_rate_ves_per_usd: rounded,
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1)
      .select('company_name, cash_register_name, exchange_rate_ves_per_usd, updated_at')
      .single<DbSettingsRow>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo actualizar la tasa de cambio.');
    }

    // Registrar historial en tasas_cambio (no bloquea si la tabla aún no fue migrada)
    try {
      const profile = await this.getCurrentProfile();
      await client.from('tasas_cambio').insert({
        tasa: rateVesPerUsd,
        fuente: source,
        usuario_id: profile.id,
        usuario_nombre: profile.nombre,
      });
    } catch (histErr) {
      console.warn('No se pudo guardar el historial en tasas_cambio:', histErr);
    }

    return mapSettings(data);
  }

  async createTransfer(input: CreateTransferInput): Promise<TransferResult> {
    const client = requireSupabase();
    const { data, error } = await client.rpc('registrar_traslado', {
      p_metodo_origen: input.fromMethod,
      p_monto_origen: round2(input.fromAmount),
      p_metodo_destino: input.toMethod,
      p_monto_destino: round2(input.toAmount),
      p_tasa: round2(input.exchangeRate),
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

    const result: TransferResult = {
      transferGroupId: raw.transferGroupId,
      reference: raw.reference,
      outflow: mapMovement(raw.salida),
      inflow: mapMovement(raw.entrada),
    };

    // CERO REDUNDANCIA: 1 sola alerta TRASLADO (nunca por las patas individuales)
    void this.dispatchTelegramAlert('TRASLADO', {
      referencia: result.reference,
      monto_origen: result.outflow.amount,
      moneda_origen: result.outflow.currency,
      metodo_origen: result.outflow.method,
      monto_destino: result.inflow.amount,
      moneda_destino: result.inflow.currency,
      metodo_destino: result.inflow.method,
      tasa: round2(input.exchangeRate),
      nota: input.note?.trim() || '',
      responsable: result.outflow.createdBy,
    });

    return result;
  }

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
      .upload(path, blob, {
        contentType,
        upsert: false,
      });

    if (error) {
      throw formatSupabaseError(error, 'No se pudo subir el comprobante a Supabase Storage.');
    }

    return path;
  }

  async getReceiptSignedUrl(path: string): Promise<string> {
    const client = requireSupabase();
    const { data, error } = await client.storage
      .from('comprobantes')
      .createSignedUrl(path, 60 * 10); // URL firmada válida por 10 minutos

    if (error || !data?.signedUrl) {
      throw formatSupabaseError(error ?? {}, 'No se pudo obtener la vista previa del comprobante.');
    }

    return data.signedUrl;
  }

  async getSystemConfig(): Promise<SystemConfig> {
    const client = requireSupabase();
    const { data, error } = await client
      .from('configuracion_sistema')
      .select(
        'nombre_negocio, subtitulo_negocio, etiqueta_usd, etiqueta_ves, etiqueta_boveda, boveda_en_arqueo_operador, operador_puede_sacar_boveda, updated_at'
      )
      .eq('id', 1)
      .maybeSingle<{
        nombre_negocio: string;
        subtitulo_negocio: string;
        etiqueta_usd: string;
        etiqueta_ves: string;
        etiqueta_boveda: string;
        boveda_en_arqueo_operador: boolean;
        operador_puede_sacar_boveda: boolean;
        updated_at: string;
      }>();

    if (error || !data) {
      return {
        nombreNegocio: 'KPITAL',
        subtituloNegocio: 'Tesorería de Caja Única',
        etiquetaUsd: 'Efectivo USD',
        etiquetaVes: 'Efectivo VES',
        etiquetaBoveda: 'Bóveda',
        bovedaEnArqueoOperador: true,
        operadorPuedeSacarBoveda: true,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      nombreNegocio: data.nombre_negocio || 'KPITAL',
      subtituloNegocio: data.subtitulo_negocio || 'Tesorería de Caja Única',
      etiquetaUsd: data.etiqueta_usd || 'Efectivo USD',
      etiquetaVes: data.etiqueta_ves || 'Efectivo VES',
      etiquetaBoveda: data.etiqueta_boveda || 'Bóveda',
      bovedaEnArqueoOperador: Boolean(data.boveda_en_arqueo_operador),
      operadorPuedeSacarBoveda: Boolean(data.operador_puede_sacar_boveda),
      updatedAt: data.updated_at,
    };
  }

  async updateSystemConfig(patch: SystemConfigPatch): Promise<SystemConfig> {
    const client = requireSupabase();
    const dbPatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (patch.nombreNegocio !== undefined) dbPatch.nombre_negocio = patch.nombreNegocio.trim() || 'KPITAL';
    if (patch.subtituloNegocio !== undefined) dbPatch.subtitulo_negocio = patch.subtituloNegocio.trim() || 'Tesorería de Caja Única';
    if (patch.etiquetaUsd !== undefined) dbPatch.etiqueta_usd = patch.etiquetaUsd.trim() || 'Efectivo USD';
    if (patch.etiquetaVes !== undefined) dbPatch.etiqueta_ves = patch.etiquetaVes.trim() || 'Efectivo VES';
    if (patch.etiquetaBoveda !== undefined) dbPatch.etiqueta_boveda = patch.etiquetaBoveda.trim() || 'Bóveda';
    if (patch.bovedaEnArqueoOperador !== undefined) dbPatch.boveda_en_arqueo_operador = patch.bovedaEnArqueoOperador;
    if (patch.operadorPuedeSacarBoveda !== undefined) dbPatch.operador_puede_sacar_boveda = patch.operadorPuedeSacarBoveda;

    const { data, error } = await client
      .from('configuracion_sistema')
      .update(dbPatch)
      .eq('id', 1)
      .select(
        'nombre_negocio, subtitulo_negocio, etiqueta_usd, etiqueta_ves, etiqueta_boveda, boveda_en_arqueo_operador, operador_puede_sacar_boveda, updated_at'
      )
      .single<{
        nombre_negocio: string;
        subtitulo_negocio: string;
        etiqueta_usd: string;
        etiqueta_ves: string;
        etiqueta_boveda: string;
        boveda_en_arqueo_operador: boolean;
        operador_puede_sacar_boveda: boolean;
        updated_at: string;
      }>();

    if (error || !data) {
      throw formatSupabaseError(error ?? {}, 'No se pudo guardar la configuración del sistema.');
    }

    return {
      nombreNegocio: data.nombre_negocio,
      subtituloNegocio: data.subtitulo_negocio,
      etiquetaUsd: data.etiqueta_usd,
      etiquetaVes: data.etiqueta_ves,
      etiquetaBoveda: data.etiqueta_boveda,
      bovedaEnArqueoOperador: Boolean(data.boveda_en_arqueo_operador),
      operadorPuedeSacarBoveda: Boolean(data.operador_puede_sacar_boveda),
      updatedAt: data.updated_at,
    };
  }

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
    const dbPatch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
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

  /**
   * Despacha una alerta por Telegram Bot API de forma estrictamente no bloqueante.
   * Si falla o Telegram no responde, registra el error en consola / system_health_logs
   * sin afectar jamás la operación financiera principal.
   */
  private async dispatchTelegramAlert(
    tipo: 'MOVIMIENTO' | 'TRASLADO' | 'ANULACION' | 'ARQUEO',
    payload: Record<string, unknown>
  ): Promise<void> {
    try {
      const [settings, sysConfig] = await Promise.all([
        this.getAlertSettings(),
        this.getSystemConfig(),
      ]);
      if (!settings.telegramEnabled) return;

      const enabledByType: Record<typeof tipo, boolean> = {
        MOVIMIENTO: settings.notifyMovements,
        TRASLADO: settings.notifyTransfers,
        ANULACION: settings.notifyVoids,
        ARQUEO: settings.notifyArqueos,
      };
      if (!enabledByType[tipo]) return;

      const labelFor = (m: unknown): string => {
        if (m === 'EFECTIVO_USD') return sysConfig.etiquetaUsd;
        if (m === 'EFECTIVO_VES') return sysConfig.etiquetaVes;
        if (m === 'BOVEDA') return sysConfig.etiquetaBoveda;
        return String(m ?? '');
      };

      const enriched: Record<string, unknown> = { ...payload };
      if (typeof enriched.metodo === 'string') {
        enriched.metodo_label = labelFor(enriched.metodo);
      }
      if (typeof enriched.metodo_origen === 'string') {
        enriched.metodo_origen_label = labelFor(enriched.metodo_origen);
      }
      if (typeof enriched.metodo_destino === 'string') {
        enriched.metodo_destino_label = labelFor(enriched.metodo_destino);
      }
      if (Array.isArray(enriched.resumen_metodos)) {
        enriched.resumen_metodos = (enriched.resumen_metodos as Array<Record<string, unknown>>).map(
          (item) => ({
            ...item,
            label: labelFor(item.method),
          })
        );
      }

      const client = requireSupabase();
      const { data, error } = await client.functions.invoke('telegram-alert', {
        body: { tipo, ...enriched },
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
      // Nunca propagar errores desde el logging auxiliar
    }
  }

  async getArqueos(): Promise<ArqueoRecord[]> {
    const client = requireSupabase();
    const profile = await this.getCurrentProfile();
    if (profile.rol !== 'ADMIN') {
      return [];
    }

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

    const { data, error } = await client.rpc('registrar_arqueo', {
      p_metodos: input.methods.map((m) => ({
        method: m.method,
        countedAmount: round2(m.countedAmount),
        denominations: (m.denominations ?? [])
          .filter((d) => d.count > 0)
          .map((d) => ({
            denomination: d.denomination,
            count: Math.max(0, Math.floor(d.count)),
            subtotal: round2(d.count * d.denomination),
          })),
        looseAmount: round2(m.looseAmount ?? 0),
        reference: m.reference?.trim() || null,
      })),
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
      methods: raw.methods.map((m) => ({
        ...m,
        expectedAmount: toNum(m.expectedAmount),
        countedAmount: toNum(m.countedAmount),
        difference: toNum(m.difference),
        expectedUsd: toNum(m.expectedUsd),
        countedUsd: toNum(m.countedUsd),
        differenceUsd: toNum(m.differenceUsd),
      })),
    };

    // CERO REDUNDANCIA: 1 sola alerta ARQUEO (nunca por los AJUSTE_ARQUEO automáticos)
    void this.dispatchTelegramAlert('ARQUEO', {
      codigo_arqueo: record.folio,
      responsable: record.createdBy,
      estado: record.overallStatus,
      total_esperado_usd: round2(record.totalExpectedUsd),
      total_contado_usd: round2(record.totalCountedUsd),
      diferencia_usd: round2(record.totalDifferenceUsd),
      ajustes_count: record.adjustmentsCount,
      resumen_metodos: record.methods.map((m) => ({
        method: m.method,
        currency: m.currency,
        expected: round2(m.expectedAmount),
        counted: round2(m.countedAmount),
        difference: round2(m.difference),
        status: m.status,
        adjustmentFolio: m.adjustmentMovementFolio,
      })),
    });

    return record;
  }

  async getCashFlowReport(filters: CashFlowFilters): Promise<CashFlowReport> {
    const [settings, rawMovements] = await Promise.all([
      this.getSettings(),
      this.getMovements({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        categoryId: filters.categoryId,
        method: filters.method,
        status: 'ACTIVO',
      }),
    ]);

    // Excluir estrictamente TRASLADO de los gráficos y totales de Entradas/Salidas
    const movements = rawMovements.filter((m) => m.origin !== 'TRASLADO');

    const rate = round2(settings.exchangeRateVesPerUsd);
    const dayMap = new Map<string, CashFlowDayRow>();
    const catMap = new Map<string, CashFlowCategoryRow>();

    let totalInflowsUsd = 0;
    let totalOutflowsUsd = 0;
    let totalInflowsNative = 0;
    let totalOutflowsNative = 0;

    for (const m of movements) {
      const dateKey = toLocalDateKey(m.createdAt);
      const usdVal = toUsdEquivalent(m.amount, m.currency, rate);

      if (m.type === 'ENTRADA') {
        totalInflowsUsd = addMoney(totalInflowsUsd, usdVal);
        totalInflowsNative = addMoney(totalInflowsNative, m.amount);
      } else {
        totalOutflowsUsd = addMoney(totalOutflowsUsd, usdVal);
        totalOutflowsNative = addMoney(totalOutflowsNative, m.amount);
      }

      const dayRow = dayMap.get(dateKey) ?? {
        dateKey,
        label: formatDayLabel(dateKey),
        inflowsUsd: 0,
        outflowsUsd: 0,
        netUsd: 0,
        count: 0,
      };
      if (m.type === 'ENTRADA') dayRow.inflowsUsd = addMoney(dayRow.inflowsUsd, usdVal);
      else dayRow.outflowsUsd = addMoney(dayRow.outflowsUsd, usdVal);
      dayRow.netUsd = subMoney(dayRow.inflowsUsd, dayRow.outflowsUsd);
      dayRow.count += 1;
      dayMap.set(dateKey, dayRow);

      const catRow = catMap.get(m.categoryId) ?? {
        categoryId: m.categoryId,
        categoryName: m.categoryName,
        inflowsUsd: 0,
        outflowsUsd: 0,
        netUsd: 0,
        count: 0,
      };
      if (m.type === 'ENTRADA') catRow.inflowsUsd = addMoney(catRow.inflowsUsd, usdVal);
      else catRow.outflowsUsd = addMoney(catRow.outflowsUsd, usdVal);
      catRow.netUsd = subMoney(catRow.inflowsUsd, catRow.outflowsUsd);
      catRow.count += 1;
      catMap.set(m.categoryId, catRow);
    }

    const days = [...dayMap.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const byCategory = [...catMap.values()].sort(
      (a, b) =>
        addMoney(b.inflowsUsd, b.outflowsUsd) - addMoney(a.inflowsUsd, a.outflowsUsd)
    );

    const hasSingleMethod = Boolean(filters.method && filters.method !== 'TODOS');

    return {
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      exchangeRateVesPerUsd: rate,
      totalInflowsUsd: round2(totalInflowsUsd),
      totalOutflowsUsd: round2(totalOutflowsUsd),
      netUsd: subMoney(totalInflowsUsd, totalOutflowsUsd),
      filteredMethod: hasSingleMethod ? (filters.method as PaymentMethod) : undefined,
      totalInflowsNative: hasSingleMethod ? round2(totalInflowsNative) : undefined,
      totalOutflowsNative: hasSingleMethod ? round2(totalOutflowsNative) : undefined,
      netNative: hasSingleMethod ? subMoney(totalInflowsNative, totalOutflowsNative) : undefined,
      totalMovements: movements.length,
      days,
      byCategory,
    };
  }

  async resetSeedData(): Promise<void> {
    throw new Error(
      'Operación deshabilitada en Supabase: los datos contables en la nube son inmutables.'
    );
  }
}

export const cashService: ICashService = new SupabaseCashService();
