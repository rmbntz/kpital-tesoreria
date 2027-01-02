import type {
  AlertSettings,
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
  CasillaSummary,
  Category,
  CreateArqueoInput,
  CreateCasillaInput,
  CreateMovementInput,
  CreateTransferInput,
  CurrencyRate,
  ICashService,
  MovementFilters,
  MovementType,
  SystemConfig,
  SystemConfigPatch,
  TransferResult,
  TreasurySettings,
  UpdateCasillaInput,
  UpsertCurrencyInput,
  VoidMovementInput,
} from '../types/cash';
import { ARQUEO_CATEGORY_ID } from '../types/cash';
import {
  addMoney,
  isSameLocalDay,
  round2,
  round4,
  subMoney,
  toUsdByRate,
} from '../utils/format';

const KEYS = {
  currencies: 'kpital.sandbox.v2.currencies',
  casillas: 'kpital.sandbox.v2.casillas',
  movements: 'kpital.sandbox.v2.movements',
  categories: 'kpital.sandbox.v2.categories',
  arqueos: 'kpital.sandbox.v2.arqueos',
  config: 'kpital.sandbox.v2.config',
  seq: 'kpital.sandbox.v2.seq',
  arqSeq: 'kpital.sandbox.v2.arqSeq',
} as const;

const DEFAULT_CONFIG: SystemConfig = {
  nombreNegocio: 'SANDBOX PRUEBAS',
  subtituloNegocio: 'Caja Sandbox Multimoneda',
  updatedAt: new Date().toISOString(),
};

function read<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write<T>(key: string, val: T): void {
  window.localStorage.setItem(key, JSON.stringify(val));
}

function seedCurrencies(): CurrencyRate[] {
  const now = new Date().toISOString();
  return [
    { codigo: 'USD', nombre: 'Dólar Estadounidense', simbolo: '$', tasaPorUsd: 1, esAutomaticaBcv: false, updatedAt: now },
    { codigo: 'VES', nombre: 'Bolívar Venezolano', simbolo: 'Bs.', tasaPorUsd: 55, esAutomaticaBcv: true, updatedAt: now },
    { codigo: 'EUR', nombre: 'Euro', simbolo: '€', tasaPorUsd: 0.92, esAutomaticaBcv: false, updatedAt: now },
    { codigo: 'COP', nombre: 'Peso Colombiano', simbolo: 'COP $', tasaPorUsd: 4200, esAutomaticaBcv: false, updatedAt: now },
  ];
}

function seedCasillas(): Casilla[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'sbx-cas-usd',
      codigo: 'efectivo_usd',
      nombre: 'Efectivo USD',
      monedaCodigo: 'USD',
      icono: 'Banknote',
      color: 'emerald',
      incluirEnArqueo: true,
      usaCalculadoraBilletes: true,
      operadorPuedeSacar: true,
      orden: 1,
      activa: true,
      createdAt: now,
    },
    {
      id: 'sbx-cas-ves',
      codigo: 'efectivo_ves',
      nombre: 'Efectivo VES',
      monedaCodigo: 'VES',
      icono: 'Coins',
      color: 'blue',
      incluirEnArqueo: true,
      usaCalculadoraBilletes: true,
      operadorPuedeSacar: true,
      orden: 2,
      activa: true,
      createdAt: now,
    },
    {
      id: 'sbx-cas-boveda',
      codigo: 'boveda',
      nombre: 'Bóveda',
      monedaCodigo: 'USD',
      icono: 'Vault',
      color: 'purple',
      incluirEnArqueo: false,
      usaCalculadoraBilletes: false,
      operadorPuedeSacar: true,
      orden: 3,
      activa: true,
      createdAt: now,
    },
    {
      id: 'sbx-cas-eur',
      codigo: 'efectivo_eur',
      nombre: 'Caja EUR (Demo)',
      monedaCodigo: 'EUR',
      icono: 'Landmark',
      color: 'amber',
      incluirEnArqueo: true,
      usaCalculadoraBilletes: false,
      operadorPuedeSacar: true,
      orden: 4,
      activa: true,
      createdAt: now,
    },
  ];
}

function seedCategories(): Category[] {
  const now = new Date().toISOString();
  return [
    { id: 'cat-ventas', name: 'Ventas (Demo)', suggestedType: 'ENTRADA', isActive: true, createdAt: now },
    { id: 'cat-proveedores', name: 'Proveedores (Demo)', suggestedType: 'SALIDA', isActive: true, createdAt: now },
    { id: 'cat-gastos-op', name: 'Gastos Operativos (Demo)', suggestedType: 'SALIDA', isActive: true, createdAt: now },
    { id: 'cat-otros', name: 'Resguardo (Demo)', isActive: true, createdAt: now },
    { id: 'cat-traslado', name: 'Canje / Traslado', isActive: true, createdAt: now },
    { id: ARQUEO_CATEGORY_ID, name: 'Ajuste de Arqueo', isActive: true, createdAt: now },
  ];
}

function seedMovements(): CashMovement[] {
  const now = Date.now();
  const h = (hours: number) => new Date(now - hours * 3600_000).toISOString();
  return [
    {
      id: 'sbx-005',
      folio: 'SBX-00005',
      type: 'ENTRADA',
      amount: 320,
      casillaId: 'sbx-cas-usd',
      casillaNombre: 'Efectivo USD',
      casillaIcono: 'Banknote',
      casillaColor: 'emerald',
      currencyCode: 'USD',
      currencySymbol: '$',
      exchangeRateAtEntry: 1,
      categoryId: 'cat-ventas',
      categoryName: 'Ventas (Demo)',
      thirdParty: 'Cliente Demo Alpha',
      reference: 'DEMO-105',
      note: 'Venta ficticia en USD para pruebas',
      status: 'ACTIVO',
      origin: 'MANUAL',
      createdAt: h(1),
      createdBy: 'Admin Sandbox',
    },
    {
      id: 'sbx-004',
      folio: 'SBX-00004',
      type: 'ENTRADA',
      amount: 11000,
      casillaId: 'sbx-cas-ves',
      casillaNombre: 'Efectivo VES',
      casillaIcono: 'Coins',
      casillaColor: 'blue',
      currencyCode: 'VES',
      currencySymbol: 'Bs.',
      exchangeRateAtEntry: 55,
      categoryId: 'cat-ventas',
      categoryName: 'Ventas (Demo)',
      thirdParty: 'Cliente Demo Beta',
      reference: 'DEMO-104',
      note: 'Cobro ficticio en bolívares',
      status: 'ACTIVO',
      origin: 'MANUAL',
      createdAt: h(2),
      createdBy: 'Operador Sandbox',
    },
    {
      id: 'sbx-003',
      folio: 'SBX-00003',
      type: 'ENTRADA',
      amount: 460,
      casillaId: 'sbx-cas-eur',
      casillaNombre: 'Caja EUR (Demo)',
      casillaIcono: 'Landmark',
      casillaColor: 'amber',
      currencyCode: 'EUR',
      currencySymbol: '€',
      exchangeRateAtEntry: 0.92,
      categoryId: 'cat-ventas',
      categoryName: 'Ventas (Demo)',
      thirdParty: 'Cliente Internacional Demo',
      reference: 'DEMO-103',
      note: 'Cobro de ejemplo en euros',
      status: 'ACTIVO',
      origin: 'MANUAL',
      createdAt: h(5),
      createdBy: 'Admin Sandbox',
    },
    {
      id: 'sbx-002',
      folio: 'SBX-00002',
      type: 'ENTRADA',
      amount: 1200,
      casillaId: 'sbx-cas-boveda',
      casillaNombre: 'Bóveda',
      casillaIcono: 'Vault',
      casillaColor: 'purple',
      currencyCode: 'USD',
      currencySymbol: '$',
      exchangeRateAtEntry: 1,
      categoryId: 'cat-otros',
      categoryName: 'Resguardo (Demo)',
      thirdParty: 'Fondo Operativo Demo',
      reference: 'DEMO-102',
      note: 'Saldo ficticio resguardado en bóveda (no incluido en arqueo diario)',
      status: 'ACTIVO',
      origin: 'MANUAL',
      createdAt: h(24),
      createdBy: 'Admin Sandbox',
    },
    {
      id: 'sbx-001',
      folio: 'SBX-00001',
      type: 'ENTRADA',
      amount: 500,
      casillaId: 'sbx-cas-usd',
      casillaNombre: 'Efectivo USD',
      casillaIcono: 'Banknote',
      casillaColor: 'emerald',
      currencyCode: 'USD',
      currencySymbol: '$',
      exchangeRateAtEntry: 1,
      categoryId: 'cat-ventas',
      categoryName: 'Ventas (Demo)',
      thirdParty: 'Base Ficticia USD',
      reference: 'DEMO-101',
      note: 'Fondo inicial ficticio',
      status: 'ACTIVO',
      origin: 'MANUAL',
      createdAt: h(48),
      createdBy: 'Admin Sandbox',
    },
  ];
}

function ensureSandbox(): void {
  if (!read<CurrencyRate[]>(KEYS.currencies)) write(KEYS.currencies, seedCurrencies());
  if (!read<Casilla[]>(KEYS.casillas)) write(KEYS.casillas, seedCasillas());
  if (!read<Category[]>(KEYS.categories)) write(KEYS.categories, seedCategories());
  if (!read<CashMovement[]>(KEYS.movements)) {
    const m = seedMovements();
    write(KEYS.movements, m);
    write(KEYS.seq, m.length);
  }
  if (!read<ArqueoRecord[]>(KEYS.arqueos)) {
    write(KEYS.arqueos, []);
    write(KEYS.arqSeq, 0);
  }
  if (!read<SystemConfig>(KEYS.config)) write(KEYS.config, DEFAULT_CONFIG);
}

function nextSeq(key: string, prefix: string): string {
  const n = (read<number>(key) ?? 0) + 1;
  write(key, n);
  return `${prefix}-${String(n).padStart(5, '0')}`;
}

function resolveOverall(items: ArqueoItemResult[]): ArqueoDifferenceStatus {
  const hasF = items.some((m) => m.status === 'FALTANTE');
  const hasS = items.some((m) => m.status === 'SOBRANTE');
  if (hasF && hasS) return 'MIXTO';
  if (hasF) return 'FALTANTE';
  if (hasS) return 'SOBRANTE';
  return 'CUADRADO';
}

function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${base || 'casilla'}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Servicio 100% aislado en localStorage para el MODO SANDBOX TÉCNICO.
 * NUNCA toca Supabase ni dispara alertas reales de Telegram.
 */
class SandboxCashService implements ICashService {
  private listMovs(): CashMovement[] {
    ensureSandbox();
    const casillas = read<Casilla[]>(KEYS.casillas) ?? [];
    const currencies = read<CurrencyRate[]>(KEYS.currencies) ?? [];
    const cMap = new Map(casillas.map((c) => [c.id, c]));
    const curMap = new Map(currencies.map((c) => [c.codigo, c]));

    return [...(read<CashMovement[]>(KEYS.movements) ?? [])]
      .map((m) => {
        const cas = cMap.get(m.casillaId);
        const cur = cas ? curMap.get(cas.monedaCodigo) : curMap.get(m.currencyCode);
        return {
          ...m,
          casillaNombre: cas?.nombre ?? m.casillaNombre,
          casillaIcono: cas?.icono ?? m.casillaIcono,
          casillaColor: cas?.color ?? m.casillaColor,
          currencyCode: cas?.monedaCodigo ?? m.currencyCode,
          currencySymbol: cur?.simbolo ?? m.currencySymbol,
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async getCurrencies(): Promise<CurrencyRate[]> {
    ensureSandbox();
    return [...(read<CurrencyRate[]>(KEYS.currencies) ?? [])];
  }

  async upsertCurrency(input: UpsertCurrencyInput): Promise<CurrencyRate> {
    ensureSandbox();
    const codigo = input.codigo.trim().toUpperCase();
    const list = await this.getCurrencies();
    const entry: CurrencyRate = {
      codigo,
      nombre: input.nombre.trim() || codigo,
      simbolo: input.simbolo.trim() || codigo,
      tasaPorUsd: codigo === 'USD' ? 1 : round4(input.tasaPorUsd),
      esAutomaticaBcv: Boolean(input.esAutomaticaBcv),
      updatedAt: new Date().toISOString(),
    };
    const idx = list.findIndex((c) => c.codigo === codigo);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    write(KEYS.currencies, list);
    return entry;
  }

  async getCasillas(includeInactive = false): Promise<Casilla[]> {
    ensureSandbox();
    const list = [...(read<Casilla[]>(KEYS.casillas) ?? [])].sort((a, b) => a.orden - b.orden);
    return includeInactive ? list : list.filter((c) => c.activa);
  }

  async createCasilla(input: CreateCasillaInput): Promise<Casilla> {
    const list = await this.getCasillas(true);
    const created: Casilla = {
      id: `sbx-cas-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      codigo: slugify(input.nombre),
      nombre: input.nombre.trim(),
      monedaCodigo: input.monedaCodigo.toUpperCase(),
      icono: input.icono,
      color: input.color,
      incluirEnArqueo: input.incluirEnArqueo,
      usaCalculadoraBilletes: input.usaCalculadoraBilletes,
      operadorPuedeSacar: input.operadorPuedeSacar,
      orden: list.reduce((m, c) => Math.max(m, c.orden), 0) + 1,
      activa: true,
      createdAt: new Date().toISOString(),
    };
    write(KEYS.casillas, [...list, created]);
    return created;
  }

  async updateCasilla(id: string, patch: UpdateCasillaInput): Promise<Casilla> {
    const list = await this.getCasillas(true);
    const idx = list.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error('Casilla no encontrada en Sandbox.');
    list[idx] = { ...list[idx], ...patch };
    write(KEYS.casillas, list);
    return list[idx];
  }

  async reorderCasillas(orderedIds: string[]): Promise<void> {
    const list = await this.getCasillas(true);
    const map = new Map(list.map((c) => [c.id, c]));
    const updated = list.map((c) => {
      const pos = orderedIds.indexOf(c.id);
      return pos >= 0 ? { ...c, orden: pos + 1 } : c;
    });
    void map;
    write(KEYS.casillas, updated.sort((a, b) => a.orden - b.orden));
  }

  async getMovements(filters?: MovementFilters): Promise<CashMovement[]> {
    let list = this.listMovs();
    if (!filters) return list;
    if (filters.type && filters.type !== 'TODOS') list = list.filter((m) => m.type === filters.type);
    if (filters.casillaId && filters.casillaId !== 'TODAS') {
      list = list.filter((m) => m.casillaId === filters.casillaId);
    }
    if (filters.categoryId && filters.categoryId !== 'TODAS') {
      list = list.filter((m) => m.categoryId === filters.categoryId);
    }
    if (filters.status && filters.status !== 'TODOS') list = list.filter((m) => m.status === filters.status);
    if (filters.dateFrom) list = list.filter((m) => m.createdAt.slice(0, 10) >= filters.dateFrom!);
    if (filters.dateTo) list = list.filter((m) => m.createdAt.slice(0, 10) <= filters.dateTo!);
    if (filters.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.folio.toLowerCase().includes(q) ||
          m.thirdParty.toLowerCase().includes(q) ||
          m.categoryName.toLowerCase().includes(q) ||
          m.casillaNombre.toLowerCase().includes(q) ||
          m.note.toLowerCase().includes(q)
      );
    }
    return list;
  }

  async getRecentMovements(limit = 10): Promise<CashMovement[]> {
    return this.listMovs().slice(0, limit);
  }

  async getMovementById(id: string): Promise<CashMovement | null> {
    return this.listMovs().find((m) => m.id === id) ?? null;
  }

  async createMovement(input: CreateMovementInput): Promise<CashMovement> {
    const [cats, casillas, currencies] = await Promise.all([
      this.getCategories(),
      this.getCasillas(false),
      this.getCurrencies(),
    ]);
    const cat = cats.find((c) => c.id === input.categoryId);
    const cas = casillas.find((c) => c.id === input.casillaId);
    if (!cas) throw new Error('Casilla inválida en Sandbox.');
    const cur = currencies.find((c) => c.codigo === cas.monedaCodigo);

    const created: CashMovement = {
      id: `sbx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      folio: nextSeq(KEYS.seq, 'SBX'),
      type: input.type,
      amount: round2(input.amount),
      casillaId: cas.id,
      casillaNombre: cas.nombre,
      casillaIcono: cas.icono,
      casillaColor: cas.color,
      currencyCode: cas.monedaCodigo,
      currencySymbol: cur?.simbolo ?? '$',
      exchangeRateAtEntry: cur?.tasaPorUsd ?? 1,
      categoryId: input.categoryId,
      categoryName: cat?.name ?? 'Otros',
      thirdParty: input.thirdParty.trim(),
      reference: input.reference?.trim() || undefined,
      note: input.note.trim() || 'Registro de prueba en Sandbox',
      status: 'ACTIVO',
      origin: 'MANUAL',
      createdAt: input.createdAt ?? new Date().toISOString(),
      createdBy: input.createdBy ?? 'Técnico Sandbox',
    };
    write(KEYS.movements, [created, ...this.listMovs()]);
    return created;
  }

  async voidMovement(id: string, input: VoidMovementInput): Promise<CashMovement> {
    const list = this.listMovs();
    const idx = list.findIndex((m) => m.id === id);
    if (idx < 0) throw new Error('Movimiento sandbox no encontrado.');
    list[idx] = {
      ...list[idx],
      status: 'ANULADO',
      voidReason: input.reason.trim(),
      voidedAt: new Date().toISOString(),
      voidedBy: input.voidedBy ?? 'Admin Sandbox',
    };
    write(KEYS.movements, list);
    return list[idx];
  }

  async getSummary(): Promise<CashSummary> {
    ensureSandbox();
    const [movs, casillas, currencies] = await Promise.all([
      this.getMovements(),
      this.getCasillas(false),
      this.getCurrencies(),
    ]);
    const curMap = new Map(currencies.map((c) => [c.codigo, c]));
    const vesRate = curMap.get('VES')?.tasaPorUsd ?? 55;
    const now = new Date();

    let totalAvailableUsd = 0;
    let todayInflowsUsd = 0;
    let todayOutflowsUsd = 0;

    const summaries: CasillaSummary[] = casillas.map((cas) => {
      const cur = curMap.get(cas.monedaCodigo);
      const rate = cur?.tasaPorUsd ?? 1;
      const symbol = cur?.simbolo ?? '$';
      const rel = movs.filter((m) => m.casillaId === cas.id && m.status === 'ACTIVO');

      let nativeBal = 0;
      let todayIn = 0;
      let todayOut = 0;

      for (const m of rel) {
        nativeBal = m.type === 'ENTRADA' ? addMoney(nativeBal, m.amount) : subMoney(nativeBal, m.amount);
        if (m.origin !== 'TRASLADO' && isSameLocalDay(m.createdAt, now)) {
          if (m.type === 'ENTRADA') todayIn = addMoney(todayIn, m.amount);
          else todayOut = addMoney(todayOut, m.amount);
        }
      }

      const balUsd = toUsdByRate(nativeBal, cas.monedaCodigo, rate);
      totalAvailableUsd = addMoney(totalAvailableUsd, balUsd);
      todayInflowsUsd = addMoney(todayInflowsUsd, toUsdByRate(todayIn, cas.monedaCodigo, rate));
      todayOutflowsUsd = addMoney(todayOutflowsUsd, toUsdByRate(todayOut, cas.monedaCodigo, rate));

      return {
        casillaId: cas.id,
        codigo: cas.codigo,
        nombre: cas.nombre,
        currencyCode: cas.monedaCodigo,
        currencySymbol: symbol,
        ratePerUsd: rate,
        icono: cas.icono,
        color: cas.color,
        nativeBalance: round2(nativeBal),
        balanceInUsd: balUsd,
        todayInflowsNative: round2(todayIn),
        todayOutflowsNative: round2(todayOut),
        activeCount: rel.length,
      };
    });

    return {
      totalAvailableUsd,
      todayInflowsUsd,
      todayOutflowsUsd,
      todayNetUsd: subMoney(todayInflowsUsd, todayOutflowsUsd),
      casillas: summaries,
      exchangeRateVesPerUsd: round2(vesRate),
      totalActiveMovements: movs.filter((m) => m.status === 'ACTIVO').length,
      totalVoidedMovements: movs.filter((m) => m.status === 'ANULADO').length,
      todayMovementsCount: movs.filter(
        (m) => m.status === 'ACTIVO' && m.origin !== 'TRASLADO' && isSameLocalDay(m.createdAt, now)
      ).length,
      lastUpdatedAt: new Date().toISOString(),
    };
  }

  async getCategories(): Promise<Category[]> {
    ensureSandbox();
    return [...(read<Category[]>(KEYS.categories) ?? [])];
  }

  async createCategory(name: string, suggestedType?: MovementType): Promise<Category> {
    const list = await this.getCategories();
    const cat: Category = {
      id: `sbx-cat-${Date.now()}`,
      name: name.trim(),
      suggestedType,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    write(KEYS.categories, [...list, cat]);
    return cat;
  }

  async updateCategory(
    id: string,
    patch: Partial<Pick<Category, 'name' | 'isActive' | 'suggestedType'>>
  ): Promise<Category> {
    const list = await this.getCategories();
    const idx = list.findIndex((c) => c.id === id);
    if (idx < 0) throw new Error('Categoría sandbox no encontrada.');
    list[idx] = { ...list[idx], ...patch };
    write(KEYS.categories, list);
    return list[idx];
  }

  async getSettings(): Promise<TreasurySettings> {
    const [cfg, currencies] = await Promise.all([this.getSystemConfig(), this.getCurrencies()]);
    const vesRate = currencies.find((c) => c.codigo === 'VES')?.tasaPorUsd ?? 55;
    return {
      companyName: cfg.nombreNegocio,
      cashRegisterName: cfg.subtituloNegocio,
      exchangeRateVesPerUsd: round2(vesRate),
      updatedAt: cfg.updatedAt,
    };
  }

  async updateExchangeRate(rateVesPerUsd: number): Promise<TreasurySettings> {
    await this.upsertCurrency({
      codigo: 'VES',
      nombre: 'Bolívar Venezolano',
      simbolo: 'Bs.',
      tasaPorUsd: round4(rateVesPerUsd),
      esAutomaticaBcv: true,
    });
    return this.getSettings();
  }

  async getSystemConfig(): Promise<SystemConfig> {
    ensureSandbox();
    return read<SystemConfig>(KEYS.config) ?? DEFAULT_CONFIG;
  }

  async updateSystemConfig(patch: SystemConfigPatch): Promise<SystemConfig> {
    const current = await this.getSystemConfig();
    const updated: SystemConfig = { ...current, ...patch, updatedAt: new Date().toISOString() };
    write(KEYS.config, updated);
    return updated;
  }

  async createTransfer(input: CreateTransferInput): Promise<TransferResult> {
    const [casillas, currencies] = await Promise.all([
      this.getCasillas(false),
      this.getCurrencies(),
    ]);
    const fromCas = casillas.find((c) => c.id === input.fromCasillaId);
    const toCas = casillas.find((c) => c.id === input.toCasillaId);
    if (!fromCas || !toCas) throw new Error('Casillas inválidas para el traslado.');

    const curMap = new Map(currencies.map((c) => [c.codigo, c]));
    const groupId = `sbx-tr-${Date.now()}`;
    const ref = `SBX-TR-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const now = new Date().toISOString();

    const outflow: CashMovement = {
      id: `${groupId}-out`,
      folio: nextSeq(KEYS.seq, 'SBX'),
      type: 'SALIDA',
      amount: round2(input.fromAmount),
      casillaId: fromCas.id,
      casillaNombre: fromCas.nombre,
      casillaIcono: fromCas.icono,
      casillaColor: fromCas.color,
      currencyCode: fromCas.monedaCodigo,
      currencySymbol: curMap.get(fromCas.monedaCodigo)?.simbolo ?? '$',
      exchangeRateAtEntry: round4(input.exchangeRate),
      categoryId: 'cat-traslado',
      categoryName: 'Canje / Traslado',
      thirdParty: `Traslado interno → ${toCas.nombre}`,
      reference: ref,
      note: input.note?.trim() || 'Traslado ficticio en Sandbox',
      status: 'ACTIVO',
      origin: 'TRASLADO',
      transferGroupId: groupId,
      createdAt: now,
      createdBy: 'Sandbox',
    };
    const inflow: CashMovement = {
      id: `${groupId}-in`,
      folio: nextSeq(KEYS.seq, 'SBX'),
      type: 'ENTRADA',
      amount: round2(input.toAmount),
      casillaId: toCas.id,
      casillaNombre: toCas.nombre,
      casillaIcono: toCas.icono,
      casillaColor: toCas.color,
      currencyCode: toCas.monedaCodigo,
      currencySymbol: curMap.get(toCas.monedaCodigo)?.simbolo ?? '$',
      exchangeRateAtEntry: round4(input.exchangeRate),
      categoryId: 'cat-traslado',
      categoryName: 'Canje / Traslado',
      thirdParty: `Traslado interno ← ${fromCas.nombre}`,
      reference: ref,
      note: input.note?.trim() || 'Traslado ficticio en Sandbox',
      status: 'ACTIVO',
      origin: 'TRASLADO',
      transferGroupId: groupId,
      createdAt: now,
      createdBy: 'Sandbox',
    };

    write(KEYS.movements, [inflow, outflow, ...this.listMovs()]);
    return { transferGroupId: groupId, reference: ref, outflow, inflow };
  }

  async uploadReceipt(): Promise<string> {
    throw new Error('En Modo Sandbox no se suben archivos al Storage real.');
  }

  async getReceiptSignedUrl(): Promise<string> {
    throw new Error('No hay archivos reales en Modo Sandbox.');
  }

  async getAlertSettings(): Promise<AlertSettings> {
    return {
      telegramEnabled: false,
      notifyMovements: false,
      notifyTransfers: false,
      notifyVoids: false,
      notifyArqueos: false,
      updatedAt: new Date().toISOString(),
    };
  }

  async updateAlertSettings(): Promise<AlertSettings> {
    return this.getAlertSettings();
  }

  async getArqueos(): Promise<ArqueoRecord[]> {
    ensureSandbox();
    return [...(read<ArqueoRecord[]>(KEYS.arqueos) ?? [])];
  }

  async getArqueoById(id: string): Promise<ArqueoRecord | null> {
    return (await this.getArqueos()).find((a) => a.id === id) ?? null;
  }

  async createArqueo(input: CreateArqueoInput): Promise<ArqueoRecord> {
    const [summary, casillas, currencies] = await Promise.all([
      this.getSummary(),
      this.getCasillas(false),
      this.getCurrencies(),
    ]);
    const curMap = new Map(currencies.map((c) => [c.codigo, c]));
    const arqueable = casillas.filter((c) => c.incluirEnArqueo);
    const folio = nextSeq(KEYS.arqSeq, 'SBX-ARQ');
    const now = new Date().toISOString();
    const list = this.listMovs();
    const newAdjs: CashMovement[] = [];

    let totalExpectedUsd = 0;
    let totalCountedUsd = 0;

    const items: ArqueoItemResult[] = arqueable.map((cas) => {
      const inp = input.items.find((i) => i.casillaId === cas.id);
      const counted = round2(inp?.countedAmount ?? 0);
      const cur = curMap.get(cas.monedaCodigo);
      const rate = cur?.tasaPorUsd ?? 1;
      const symbol = cur?.simbolo ?? '$';
      const bucket = summary.casillas.find((b) => b.casillaId === cas.id);
      const expected = round2(bucket?.nativeBalance ?? 0);
      const rawDiff = subMoney(counted, expected);
      const diff = Math.abs(rawDiff) < 0.01 ? 0 : rawDiff;
      const status: ArqueoDifferenceStatus =
        diff === 0 ? 'CUADRADO' : diff > 0 ? 'SOBRANTE' : 'FALTANTE';

      const expUsd = toUsdByRate(expected, cas.monedaCodigo, rate);
      const cntUsd = toUsdByRate(counted, cas.monedaCodigo, rate);
      totalExpectedUsd = addMoney(totalExpectedUsd, expUsd);
      totalCountedUsd = addMoney(totalCountedUsd, cntUsd);

      let adjFolio: string | undefined;
      let adjId: string | undefined;
      if (diff !== 0) {
        adjFolio = nextSeq(KEYS.seq, 'SBX');
        adjId = `sbx-adj-${Date.now()}-${cas.codigo}`;
        newAdjs.push({
          id: adjId,
          folio: adjFolio,
          type: diff > 0 ? 'ENTRADA' : 'SALIDA',
          amount: Math.abs(diff),
          casillaId: cas.id,
          casillaNombre: cas.nombre,
          casillaIcono: cas.icono,
          casillaColor: cas.color,
          currencyCode: cas.monedaCodigo,
          currencySymbol: symbol,
          exchangeRateAtEntry: rate,
          categoryId: ARQUEO_CATEGORY_ID,
          categoryName: 'Ajuste de Arqueo',
          thirdParty: 'Arqueo Ciego Sandbox',
          reference: folio,
          note: `${diff > 0 ? 'Sobrante' : 'Faltante'} ficticio (${cas.nombre})`,
          status: 'ACTIVO',
          origin: 'AJUSTE_ARQUEO',
          arqueoFolio: folio,
          createdAt: now,
          createdBy: input.createdBy ?? 'Sandbox',
        });
      }

      return {
        casillaId: cas.id,
        casillaCodigo: cas.codigo,
        casillaNombre: cas.nombre,
        currencyCode: cas.monedaCodigo,
        currencySymbol: symbol,
        ratePerUsd: rate,
        expectedAmount: expected,
        countedAmount: counted,
        difference: diff,
        expectedUsd: expUsd,
        countedUsd: cntUsd,
        differenceUsd: subMoney(cntUsd, expUsd),
        status,
        denominations: inp?.denominations,
        looseAmount: inp?.looseAmount,
        reference: inp?.reference,
        adjustmentMovementId: adjId,
        adjustmentMovementFolio: adjFolio,
      };
    });

    if (newAdjs.length > 0) write(KEYS.movements, [...newAdjs, ...list]);

    const record: ArqueoRecord = {
      id: `sbx-arq-${Date.now()}`,
      folio,
      createdAt: now,
      createdBy: input.createdBy ?? 'Sandbox',
      exchangeRateVesPerUsd: summary.exchangeRateVesPerUsd,
      items,
      totalExpectedUsd,
      totalCountedUsd,
      totalDifferenceUsd: subMoney(totalCountedUsd, totalExpectedUsd),
      overallStatus: resolveOverall(items),
      note: input.note?.trim() || 'Arqueo ciego de prueba',
      adjustmentsCount: newAdjs.length,
    };
    write(KEYS.arqueos, [record, ...(read<ArqueoRecord[]>(KEYS.arqueos) ?? [])]);
    return record;
  }

  async getCashFlowReport(filters: CashFlowFilters): Promise<CashFlowReport> {
    const [settings, casillas, currencies, raw] = await Promise.all([
      this.getSettings(),
      this.getCasillas(true),
      this.getCurrencies(),
      this.getMovements({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        categoryId: filters.categoryId,
        casillaId: filters.casillaId,
        status: 'ACTIVO',
      }),
    ]);
    const movs = raw.filter((m) => m.origin !== 'TRASLADO');
    const curMap = new Map(currencies.map((c) => [c.codigo, c]));
    const dayMap = new Map<string, CashFlowDayRow>();
    const catMap = new Map<string, CashFlowCategoryRow>();

    let totalInUsd = 0;
    let totalOutUsd = 0;
    let totalInNative = 0;
    let totalOutNative = 0;

    for (const m of movs) {
      const curRate = curMap.get(m.currencyCode)?.tasaPorUsd ?? m.exchangeRateAtEntry ?? 1;
      const usdVal = toUsdByRate(m.amount, m.currencyCode, curRate);
      const key = m.createdAt.slice(0, 10);

      if (!dayMap.has(key)) {
        const [y, mo, d] = key.split('-').map(Number);
        const label = new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: 'short' }).format(
          new Date(y, (mo || 1) - 1, d || 1)
        );
        dayMap.set(key, { dateKey: key, label, inflowsUsd: 0, outflowsUsd: 0, netUsd: 0, count: 0 });
      }
      const dr = dayMap.get(key)!;
      dr.count += 1;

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
      const cr = catMap.get(m.categoryId)!;
      cr.count += 1;

      if (m.type === 'ENTRADA') {
        totalInUsd = addMoney(totalInUsd, usdVal);
        totalInNative = addMoney(totalInNative, m.amount);
        dr.inflowsUsd = addMoney(dr.inflowsUsd, usdVal);
        cr.inflowsUsd = addMoney(cr.inflowsUsd, usdVal);
      } else {
        totalOutUsd = addMoney(totalOutUsd, usdVal);
        totalOutNative = addMoney(totalOutNative, m.amount);
        dr.outflowsUsd = addMoney(dr.outflowsUsd, usdVal);
        cr.outflowsUsd = addMoney(cr.outflowsUsd, usdVal);
      }
    }

    const singleCasilla =
      filters.casillaId && filters.casillaId !== 'TODAS'
        ? casillas.find((c) => c.id === filters.casillaId)
        : undefined;

    return {
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      exchangeRateVesPerUsd: settings.exchangeRateVesPerUsd,
      totalInflowsUsd: round2(totalInUsd),
      totalOutflowsUsd: round2(totalOutUsd),
      netUsd: subMoney(totalInUsd, totalOutUsd),
      filteredCasillaId: singleCasilla?.id,
      filteredCasillaNombre: singleCasilla?.nombre,
      filteredCurrencyCode: singleCasilla?.monedaCodigo,
      filteredCurrencySymbol: singleCasilla
        ? curMap.get(singleCasilla.monedaCodigo)?.simbolo
        : undefined,
      totalInflowsNative: singleCasilla ? round2(totalInNative) : undefined,
      totalOutflowsNative: singleCasilla ? round2(totalOutNative) : undefined,
      netNative: singleCasilla ? subMoney(totalInNative, totalOutNative) : undefined,
      totalMovements: movs.length,
      days: Array.from(dayMap.values())
        .map((d) => ({ ...d, netUsd: subMoney(d.inflowsUsd, d.outflowsUsd) }))
        .sort((a, b) => a.dateKey.localeCompare(b.dateKey)),
      byCategory: Array.from(catMap.values())
        .map((c) => ({ ...c, netUsd: subMoney(c.inflowsUsd, c.outflowsUsd) }))
        .sort((a, b) => b.inflowsUsd + b.outflowsUsd - (a.inflowsUsd + a.outflowsUsd)),
    };
  }

  async resetSeedData(): Promise<void> {
    write(KEYS.currencies, seedCurrencies());
    write(KEYS.casillas, seedCasillas());
    write(KEYS.categories, seedCategories());
    const m = seedMovements();
    write(KEYS.movements, m);
    write(KEYS.seq, m.length);
    write(KEYS.arqueos, []);
    write(KEYS.arqSeq, 0);
    write(KEYS.config, DEFAULT_CONFIG);
  }
}

export const sandboxCashService = new SandboxCashService();
