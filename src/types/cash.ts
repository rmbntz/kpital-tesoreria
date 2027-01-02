export type MovementType = 'ENTRADA' | 'SALIDA';

export type MovementOrigin = 'MANUAL' | 'AJUSTE_ARQUEO' | 'TRASLADO';

export type MovementStatus = 'ACTIVO' | 'ANULADO';

export type UserRole = 'ADMIN' | 'OPERADOR' | 'TECNICO';

export type CasillaIconKey =
  | 'Banknote'
  | 'Coins'
  | 'Vault'
  | 'Landmark'
  | 'CreditCard'
  | 'Wallet';

export type CasillaColorKey =
  | 'emerald'
  | 'blue'
  | 'purple'
  | 'amber'
  | 'rose'
  | 'slate';

export const CASILLA_ICON_KEYS: CasillaIconKey[] = [
  'Banknote',
  'Coins',
  'Vault',
  'Landmark',
  'CreditCard',
  'Wallet',
];

export const CASILLA_COLOR_KEYS: CasillaColorKey[] = [
  'emerald',
  'blue',
  'purple',
  'amber',
  'rose',
  'slate',
];

export interface CurrencyRate {
  codigo: string;
  nombre: string;
  simbolo: string;
  /** Unidades de esta moneda equivalentes a 1 USD (USD siempre es 1) */
  tasaPorUsd: number;
  esAutomaticaBcv: boolean;
  updatedAt: string;
}

export interface UpsertCurrencyInput {
  codigo: string;
  nombre: string;
  simbolo: string;
  tasaPorUsd: number;
  esAutomaticaBcv?: boolean;
}

export interface Casilla {
  id: string;
  codigo: string;
  nombre: string;
  monedaCodigo: string;
  icono: CasillaIconKey;
  color: CasillaColorKey;
  incluirEnArqueo: boolean;
  usaCalculadoraBilletes: boolean;
  operadorPuedeSacar: boolean;
  orden: number;
  activa: boolean;
  createdAt: string;
}

export interface CreateCasillaInput {
  nombre: string;
  monedaCodigo: string;
  icono: CasillaIconKey;
  color: CasillaColorKey;
  incluirEnArqueo: boolean;
  usaCalculadoraBilletes: boolean;
  operadorPuedeSacar: boolean;
}

export type UpdateCasillaInput = Partial<
  Pick<
    Casilla,
    | 'nombre'
    | 'monedaCodigo'
    | 'icono'
    | 'color'
    | 'incluirEnArqueo'
    | 'usaCalculadoraBilletes'
    | 'operadorPuedeSacar'
    | 'orden'
    | 'activa'
  >
>;

export interface CasillaSummary {
  casillaId: string;
  codigo: string;
  nombre: string;
  currencyCode: string;
  currencySymbol: string;
  ratePerUsd: number;
  icono: CasillaIconKey;
  color: CasillaColorKey;
  nativeBalance: number;
  balanceInUsd: number;
  todayInflowsNative: number;
  todayOutflowsNative: number;
  activeCount: number;
}

export type AppRoute =
  | 'inicio'
  | 'movimientos'
  | 'arqueo'
  | 'reportes'
  | 'configuracion'
  | 'diagnostico'
  | 'sandbox';

export const ARQUEO_CATEGORY_ID = 'cat-ajuste-arqueo';

export const USD_DENOMINATIONS = [100, 50, 20, 10, 5, 1] as const;
export const VES_DENOMINATIONS = [500, 200, 100, 50, 20, 10, 5] as const;
export const EUR_DENOMINATIONS = [200, 100, 50, 20, 10, 5] as const;
export const COP_DENOMINATIONS = [100000, 50000, 20000, 10000, 5000, 2000] as const;

export function getDenominationsForCurrency(currencyCode: string): readonly number[] {
  switch (currencyCode.toUpperCase()) {
    case 'VES':
      return VES_DENOMINATIONS;
    case 'EUR':
      return EUR_DENOMINATIONS;
    case 'COP':
      return COP_DENOMINATIONS;
    default:
      return USD_DENOMINATIONS;
  }
}

export interface DenominationLine {
  denomination: number;
  count: number;
  subtotal: number;
}

export interface Category {
  id: string;
  name: string;
  suggestedType?: MovementType;
  isActive: boolean;
  createdAt: string;
}

export interface CashMovement {
  id: string;
  folio: string;
  type: MovementType;
  /** Monto siempre positivo en la moneda nativa de la casilla */
  amount: number;
  casillaId: string;
  casillaNombre: string;
  casillaIcono?: CasillaIconKey;
  casillaColor?: CasillaColorKey;
  currencyCode: string;
  currencySymbol: string;
  /** Tasa referencial registrada al momento de crear el movimiento (unidades por 1 USD) */
  exchangeRateAtEntry: number;
  categoryId: string;
  categoryName: string;
  thirdParty: string;
  reference?: string;
  note: string;
  status: MovementStatus;
  origin: MovementOrigin;
  arqueoFolio?: string;
  transferGroupId?: string;
  receiptPath?: string;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string;
  createdAt: string;
  createdBy: string;
}

export interface CreateMovementInput {
  type: MovementType;
  amount: number;
  casillaId: string;
  categoryId: string;
  thirdParty: string;
  reference?: string;
  note: string;
  receiptPath?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface CreateTransferInput {
  fromCasillaId: string;
  fromAmount: number;
  toCasillaId: string;
  toAmount: number;
  exchangeRate: number;
  note?: string;
}

export interface TransferResult {
  transferGroupId: string;
  reference: string;
  outflow: CashMovement;
  inflow: CashMovement;
}

export interface SystemConfig {
  nombreNegocio: string;
  subtituloNegocio: string;
  updatedAt: string;
}

export type SystemConfigPatch = Partial<Pick<SystemConfig, 'nombreNegocio' | 'subtituloNegocio'>>;

export interface AlertSettings {
  telegramEnabled: boolean;
  notifyMovements: boolean;
  notifyTransfers: boolean;
  notifyVoids: boolean;
  notifyArqueos: boolean;
  updatedAt: string;
}

export type AlertSettingsPatch = Partial<
  Pick<
    AlertSettings,
    | 'telegramEnabled'
    | 'notifyMovements'
    | 'notifyTransfers'
    | 'notifyVoids'
    | 'notifyArqueos'
  >
>;

export interface VoidMovementInput {
  reason: string;
  voidedBy?: string;
}

export interface MovementFilters {
  search?: string;
  type?: MovementType | 'TODOS';
  casillaId?: string | 'TODAS';
  categoryId?: string | 'TODAS';
  status?: MovementStatus | 'TODOS';
  /** Fecha ISO yyyy-MM-dd inclusive */
  dateFrom?: string;
  /** Fecha ISO yyyy-MM-dd inclusive */
  dateTo?: string;
}

export interface CashSummary {
  /** Dinero total disponible consolidado en USD equivalente */
  totalAvailableUsd: number;
  /** Entradas del día consolidado en USD equivalente (solo movimientos ACTIVOS, excluye TRASLADO) */
  todayInflowsUsd: number;
  /** Salidas del día consolidado en USD equivalente (solo movimientos ACTIVOS, excluye TRASLADO) */
  todayOutflowsUsd: number;
  /** Flujo neto del día en USD equivalente */
  todayNetUsd: number;
  /** Desglose dinámico por cada casilla activa */
  casillas: CasillaSummary[];
  /** Tasa referencial VES por 1 USD (para acceso rápido en la barra superior) */
  exchangeRateVesPerUsd: number;
  totalActiveMovements: number;
  totalVoidedMovements: number;
  todayMovementsCount: number;
  lastUpdatedAt: string;
}

export interface TreasurySettings {
  companyName: string;
  cashRegisterName: string;
  exchangeRateVesPerUsd: number;
  updatedAt: string;
}

export type ArqueoDifferenceStatus = 'CUADRADO' | 'SOBRANTE' | 'FALTANTE' | 'MIXTO';

export interface ArqueoItemInput {
  casillaId: string;
  countedAmount: number;
  denominations?: DenominationLine[];
  looseAmount?: number;
  reference?: string;
}

export interface ArqueoItemResult extends ArqueoItemInput {
  casillaCodigo: string;
  casillaNombre: string;
  currencyCode: string;
  currencySymbol: string;
  ratePerUsd: number;
  expectedAmount: number;
  difference: number;
  expectedUsd: number;
  countedUsd: number;
  differenceUsd: number;
  status: ArqueoDifferenceStatus;
  adjustmentMovementFolio?: string;
  adjustmentMovementId?: string;
}

export interface ArqueoRecord {
  id: string;
  folio: string;
  createdAt: string;
  createdBy: string;
  exchangeRateVesPerUsd: number;
  items: ArqueoItemResult[];
  totalExpectedUsd: number;
  totalCountedUsd: number;
  totalDifferenceUsd: number;
  overallStatus: ArqueoDifferenceStatus;
  note: string;
  adjustmentsCount: number;
}

export interface CreateArqueoInput {
  createdBy?: string;
  note?: string;
  items: ArqueoItemInput[];
}

export type ReportDatePreset = 'HOY' | 'SEMANA' | 'MES' | 'PERSONALIZADO';

export interface CashFlowFilters {
  dateFrom: string;
  dateTo: string;
  categoryId?: string | 'TODAS';
  casillaId?: string | 'TODAS';
}

export interface CashFlowDayRow {
  dateKey: string;
  label: string;
  inflowsUsd: number;
  outflowsUsd: number;
  netUsd: number;
  count: number;
}

export interface CashFlowCategoryRow {
  categoryId: string;
  categoryName: string;
  inflowsUsd: number;
  outflowsUsd: number;
  netUsd: number;
  count: number;
}

export interface CashFlowReport {
  dateFrom: string;
  dateTo: string;
  exchangeRateVesPerUsd: number;
  totalInflowsUsd: number;
  totalOutflowsUsd: number;
  netUsd: number;
  filteredCasillaId?: string;
  filteredCasillaNombre?: string;
  filteredCurrencyCode?: string;
  filteredCurrencySymbol?: string;
  totalInflowsNative?: number;
  totalOutflowsNative?: number;
  netNative?: number;
  totalMovements: number;
  days: CashFlowDayRow[];
  byCategory: CashFlowCategoryRow[];
}

/**
 * Contrato desacoplado para capa de persistencia (Supabase / Sandbox).
 * IMPORTANTE (Inmutabilidad): NO expone DELETE físico sobre movimientos ni arqueos.
 */
export interface ICashService {
  // Catálogo dinámico de monedas y casillas
  getCurrencies(): Promise<CurrencyRate[]>;
  upsertCurrency(input: UpsertCurrencyInput): Promise<CurrencyRate>;
  getCasillas(includeInactive?: boolean): Promise<Casilla[]>;
  createCasilla(input: CreateCasillaInput): Promise<Casilla>;
  updateCasilla(id: string, patch: UpdateCasillaInput): Promise<Casilla>;
  reorderCasillas(orderedIds: string[]): Promise<void>;

  getMovements(filters?: MovementFilters): Promise<CashMovement[]>;
  getRecentMovements(limit?: number): Promise<CashMovement[]>;
  getMovementById(id: string): Promise<CashMovement | null>;
  createMovement(input: CreateMovementInput): Promise<CashMovement>;
  voidMovement(id: string, input: VoidMovementInput): Promise<CashMovement>;

  getSummary(): Promise<CashSummary>;

  getCategories(): Promise<Category[]>;
  createCategory(name: string, suggestedType?: MovementType): Promise<Category>;
  updateCategory(
    id: string,
    patch: Partial<Pick<Category, 'name' | 'isActive' | 'suggestedType'>>
  ): Promise<Category>;

  getSettings(): Promise<TreasurySettings>;
  updateExchangeRate(rateVesPerUsd: number, source?: string): Promise<TreasurySettings>;

  // Configuración white-label
  getSystemConfig(): Promise<SystemConfig>;
  updateSystemConfig(patch: SystemConfigPatch): Promise<SystemConfig>;

  // Canjes / Traslados internos
  createTransfer(input: CreateTransferInput): Promise<TransferResult>;

  // Comprobantes privados en Supabase Storage
  uploadReceipt(blob: Blob, contentType: string, extension: string): Promise<string>;
  getReceiptSignedUrl(path: string): Promise<string>;

  // Alertas por Telegram Bot API (con cero redundancia)
  getAlertSettings(): Promise<AlertSettings>;
  updateAlertSettings(patch: AlertSettingsPatch): Promise<AlertSettings>;

  // Arqueo de Caja Ciego Dinámico
  getArqueos(): Promise<ArqueoRecord[]>;
  getArqueoById(id: string): Promise<ArqueoRecord | null>;
  createArqueo(input: CreateArqueoInput): Promise<ArqueoRecord>;

  // Reportes de Flujo de Caja
  getCashFlowReport(filters: CashFlowFilters): Promise<CashFlowReport>;
}
