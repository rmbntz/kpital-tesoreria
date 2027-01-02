import {
  ArrowLeftRight,
  BarChart3,
  ClipboardCheck,
  FlaskConical,
  LayoutDashboard,
  RotateCcw,
  Settings,
  Shield,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { OverrideSystemConfigProvider } from '../../context/SystemConfigContext';
import { sandboxCashService } from '../../services/sandboxCashService';
import type {
  AlertSettings,
  ArqueoRecord,
  CashFlowFilters,
  CashMovement,
  CashSummary,
  Casilla,
  Category,
  CreateArqueoInput,
  CreateCasillaInput,
  CreateMovementInput,
  CreateTransferInput,
  CurrencyRate,
  MovementFilters,
  MovementType,
  SystemConfig,
  SystemConfigPatch,
  UpdateCasillaInput,
  UpsertCurrencyInput,
} from '../../types/cash';
import { fetchOfficialBcvRate } from '../../utils/bcvRate';
import { ArqueoReceiptModal } from '../arqueo/ArqueoReceiptModal';
import { CategoryManagerModal } from '../movements/CategoryManagerModal';
import { MovementDetailModal } from '../movements/MovementDetailModal';
import { MovementModal } from '../movements/MovementModal';
import { TransferModal } from '../movements/TransferModal';
import { VoidMovementModal } from '../movements/VoidMovementModal';
import { ArqueoView } from './ArqueoView';
import { ConfiguracionView } from './ConfiguracionView';
import { DashboardView } from './DashboardView';
import { MovementsView } from './MovementsView';
import { ReportsView } from './ReportsView';

type SandboxTab = 'inicio' | 'movimientos' | 'arqueo' | 'reportes' | 'configuracion';
type SimulatedRole = 'ADMIN' | 'OPERADOR';

const DEFAULT_FILTERS: MovementFilters = {
  search: '',
  type: 'TODOS',
  casillaId: 'TODAS',
  categoryId: 'TODAS',
  status: 'TODOS',
};

const DISABLED_SANDBOX_ALERTS: AlertSettings = {
  telegramEnabled: false,
  notifyMovements: false,
  notifyTransfers: false,
  notifyVoids: false,
  notifyArqueos: false,
  updatedAt: '',
};

interface TecnicoSandboxViewProps {
  onNotify: (title: string, description?: string, tone?: 'success' | 'error' | 'info') => void;
}

export function TecnicoSandboxView({ onNotify }: TecnicoSandboxViewProps) {
  const [simulatedRole, setSimulatedRole] = useState<SimulatedRole>('ADMIN');
  const [tab, setTab] = useState<SandboxTab>('inicio');
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [recent, setRecent] = useState<CashMovement[]>([]);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [arqueos, setArqueos] = useState<ArqueoRecord[]>([]);
  const [sandboxConfig, setSandboxConfig] = useState<SystemConfig | null>(null);
  const [casillas, setCasillas] = useState<Casilla[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyRate[]>([]);
  const [filters, setFilters] = useState<MovementFilters>(DEFAULT_FILTERS);
  const [reportsInitialTab, setReportsInitialTab] = useState<'flujo' | 'arqueos'>('flujo');

  const [movementModal, setMovementModal] = useState<{ open: boolean; type: MovementType }>({
    open: false,
    type: 'ENTRADA',
  });
  const [transferOpen, setTransferOpen] = useState(false);
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [selectedMovement, setSelectedMovement] = useState<CashMovement | null>(null);
  const [movementToVoid, setMovementToVoid] = useState<CashMovement | null>(null);
  const [selectedArqueo, setSelectedArqueo] = useState<ArqueoRecord | null>(null);

  const isSimAdmin = simulatedRole === 'ADMIN';

  const refresh = useCallback(async (currentFilters: MovementFilters = filters) => {
    const [nextSummary, nextRecent, nextMovs, nextCats, nextArqueos, nextConfig, nextCas, nextCur] =
      await Promise.all([
        sandboxCashService.getSummary(),
        sandboxCashService.getRecentMovements(10),
        sandboxCashService.getMovements(currentFilters),
        sandboxCashService.getCategories(),
        sandboxCashService.getArqueos(),
        sandboxCashService.getSystemConfig(),
        sandboxCashService.getCasillas(true),
        sandboxCashService.getCurrencies(),
      ]);
    setSummary(nextSummary);
    setRecent(nextRecent);
    setMovements(nextMovs);
    setCategories(nextCats);
    setArqueos(nextArqueos);
    setSandboxConfig(nextConfig);
    setCasillas(nextCas);
    setCurrencies(nextCur);
  }, [filters]);

  useEffect(() => {
    void refresh(DEFAULT_FILTERS);
  }, []);

  const handleSwitchRole = (nextRole: SimulatedRole) => {
    setSimulatedRole(nextRole);
    if (nextRole === 'OPERADOR' && (tab === 'reportes' || tab === 'configuracion')) {
      setTab('inicio');
    }
    onNotify(
      `Vista Sandbox: ${nextRole}`,
      nextRole === 'ADMIN'
        ? 'Ves lo mismo que el Administrador (saldos, reportes, casillas dinámicas).'
        : 'Ves lo mismo que un Operador (saldo oculto, permisos por casilla).',
      'info'
    );
  };

  const handleReset = async () => {
    await sandboxCashService.resetSeedData();
    setFilters(DEFAULT_FILTERS);
    await refresh(DEFAULT_FILTERS);
    onNotify('Sandbox reiniciado', 'Se restauraron las casillas y movimientos ficticios (incluyendo EUR).', 'info');
  };

  const handleUpdateConfig = useCallback(async (patch: SystemConfigPatch) => {
    const updated = await sandboxCashService.updateSystemConfig(patch);
    setSandboxConfig(updated);
    return updated;
  }, []);

  const handleUpsertCurrency = useCallback(async (input: UpsertCurrencyInput) => {
    const updated = await sandboxCashService.upsertCurrency(input);
    setCurrencies(await sandboxCashService.getCurrencies());
    return updated;
  }, []);

  const handleCreateCasilla = useCallback(async (input: CreateCasillaInput) => {
    const created = await sandboxCashService.createCasilla(input);
    setCasillas(await sandboxCashService.getCasillas(true));
    return created;
  }, []);

  const handleUpdateCasilla = useCallback(async (id: string, patch: UpdateCasillaInput) => {
    const updated = await sandboxCashService.updateCasilla(id, patch);
    setCasillas(await sandboxCashService.getCasillas(true));
    return updated;
  }, []);

  const handleReorderCasillas = useCallback(async (orderedIds: string[]) => {
    await sandboxCashService.reorderCasillas(orderedIds);
    setCasillas(await sandboxCashService.getCasillas(true));
  }, []);

  const handleSyncBcvSandbox = async () => {
    try {
      const bcv = await fetchOfficialBcvRate();
      await sandboxCashService.updateExchangeRate(bcv.rate);
      await refresh(filters);
      onNotify('Tasa BCV consultada (Sandbox)', `Bs. ${bcv.rate.toFixed(2)} aplicada solo localmente.`, 'success');
    } catch {
      onNotify('No se pudo consultar BCV', 'Edita la tasa VES manualmente.', 'error');
    }
  };

  const handleCreateMovement = async (input: CreateMovementInput) => {
    await sandboxCashService.createMovement({
      ...input,
      createdBy: isSimAdmin ? 'Admin Sandbox' : 'Operador Sandbox',
    });
    await refresh(filters);
    onNotify('Prueba registrada en Sandbox', 'No afectó las cuentas reales ni Telegram.', 'success');
  };

  const handleCreateTransfer = async (input: CreateTransferInput) => {
    await sandboxCashService.createTransfer(input);
    await refresh(filters);
    onNotify('Traslado de prueba registrado', 'Solo existe en tu navegador.', 'success');
  };

  const handleVoid = async (id: string, reason: string) => {
    if (!isSimAdmin) return;
    await sandboxCashService.voidMovement(id, { reason, voidedBy: 'Admin Sandbox' });
    await refresh(filters);
    onNotify('Movimiento sandbox anulado', undefined, 'info');
  };

  const handleCreateCategory = async (name: string, suggestedType?: MovementType) => {
    await sandboxCashService.createCategory(name, suggestedType);
    setCategories(await sandboxCashService.getCategories());
    onNotify('Categoría agregada (Sandbox)', undefined, 'success');
  };

  const handleUpdateCategory = async (
    id: string,
    patch: Partial<Pick<Category, 'name' | 'isActive' | 'suggestedType'>>
  ) => {
    await sandboxCashService.updateCategory(id, patch);
    setCategories(await sandboxCashService.getCategories());
    onNotify('Categoría actualizada (Sandbox)', undefined, 'success');
  };

  const handleArqueo = async (input: CreateArqueoInput): Promise<ArqueoRecord> => {
    const rec = await sandboxCashService.createArqueo(input);
    await refresh(filters);
    onNotify(`Arqueo sandbox ${rec.folio}`, 'Prueba completada sin tocar Supabase ni Telegram.', 'info');
    return rec;
  };

  const handleLoadCashFlow = useCallback(async (cfFilters: CashFlowFilters) => {
    return sandboxCashService.getCashFlowReport(cfFilters);
  }, []);

  if (!summary || !sandboxConfig) return null;

  const visibleTabs: Array<{ id: SandboxTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'inicio', label: 'Inicio', icon: LayoutDashboard },
    { id: 'movimientos', label: 'Movimientos', icon: ArrowLeftRight },
    { id: 'arqueo', label: 'Arqueo Ciego', icon: ClipboardCheck },
    ...(isSimAdmin
      ? [
          { id: 'reportes' as const, label: 'Reportes', icon: BarChart3 },
          { id: 'configuracion' as const, label: 'Configuración', icon: Settings },
        ]
      : []),
  ];

  return (
    <OverrideSystemConfigProvider
      config={sandboxConfig}
      casillas={casillas}
      currencies={currencies}
      simulatedRole={simulatedRole}
      onUpdateConfig={handleUpdateConfig}
      onUpsertCurrency={handleUpsertCurrency}
      onCreateCasilla={handleCreateCasilla}
      onUpdateCasilla={handleUpdateCasilla}
      onReorderCasillas={handleReorderCasillas}
      onRefresh={() => refresh(filters)}
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-purple-50 to-amber-50 px-4 py-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-600 text-white">
              <FlaskConical className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold tracking-wide text-purple-900 sm:text-sm">
                MODO SANDBOX TÉCNICO — Casillas Dinámicas (sin impacto real)
              </p>
              <p className="text-[11px] text-purple-700">
                Simulando: <strong>{sandboxConfig.nombreNegocio}</strong> · {sandboxConfig.subtituloNegocio}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-purple-200 bg-white p-1">
              <button
                type="button"
                onClick={() => handleSwitchRole('ADMIN')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  isSimAdmin ? 'bg-[#00B19D] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                ADMIN
              </button>
              <button
                type="button"
                onClick={() => handleSwitchRole('OPERADOR')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  !isSimAdmin ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                OPERADOR
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleReset()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-purple-200 bg-white px-3 py-2 text-xs font-bold text-purple-700 hover:bg-purple-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reiniciar
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-xs">
          {visibleTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
                  active ? 'bg-[#E6F7F5] text-[#008575]' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        {tab === 'inicio' && (
          <DashboardView
            summary={summary}
            recentMovements={recent}
            canViewLiveBalance={isSimAdmin}
            onQuickCreate={(type) => setMovementModal({ open: true, type })}
            onOpenTransfer={() => setTransferOpen(true)}
            onViewAllMovements={() => setTab('movimientos')}
            onSelectMovement={setSelectedMovement}
          />
        )}

        {tab === 'movimientos' && (
          <MovementsView
            movements={movements}
            categories={categories}
            companyName={`${sandboxConfig.nombreNegocio} (SANDBOX)`}
            exchangeRate={summary.exchangeRateVesPerUsd}
            filters={filters}
            canVoidMovements={isSimAdmin}
            canEditCategories={isSimAdmin}
            onChangeFilters={async (next) => {
              setFilters(next);
              const list = await sandboxCashService.getMovements(next);
              setMovements(list);
            }}
            onQuickCreate={(type) => setMovementModal({ open: true, type })}
            onOpenTransfer={() => setTransferOpen(true)}
            onSelectMovement={setSelectedMovement}
            onPreviewReceipt={() => onNotify('Sandbox', 'No se suben archivos reales al Storage.', 'info')}
            onRequestVoid={setMovementToVoid}
            onOpenCategoryManager={() => setCategoryManagerOpen(true)}
          />
        )}

        {tab === 'arqueo' && (
          <ArqueoView
            exchangeRate={summary.exchangeRateVesPerUsd}
            activeUserName={isSimAdmin ? 'Admin Sandbox' : 'Operador Sandbox'}
            canEditResponsible={isSimAdmin}
            canViewArqueoHistory={isSimAdmin}
            onSubmitArqueo={handleArqueo}
            onOpenReceipt={setSelectedArqueo}
            onGoToReports={() => {
              setReportsInitialTab('arqueos');
              setTab('reportes');
            }}
          />
        )}

        {tab === 'reportes' && isSimAdmin && (
          <ReportsView
            initialTab={reportsInitialTab}
            companyName={`${sandboxConfig.nombreNegocio} (SANDBOX)`}
            categories={categories}
            arqueos={arqueos}
            canViewArqueoHistory={true}
            onLoadCashFlow={handleLoadCashFlow}
            onSelectArqueo={setSelectedArqueo}
          />
        )}

        {tab === 'configuracion' && isSimAdmin && (
          <ConfiguracionView
            alertSettings={DISABLED_SANDBOX_ALERTS}
            categoriesCount={categories.length}
            onSyncBcvRate={handleSyncBcvSandbox}
            onOpenCategoryManager={() => setCategoryManagerOpen(true)}
            onOpenTelegramModal={() =>
              onNotify('Telegram desactivado en Sandbox', 'El Modo Sandbox nunca envía alertas reales.', 'info')
            }
            onAfterCatalogChange={() => refresh(filters)}
            onNotify={onNotify}
          />
        )}

        <MovementModal
          open={movementModal.open}
          initialType={movementModal.type}
          categories={categories}
          exchangeRate={summary.exchangeRateVesPerUsd}
          canEditCategories={isSimAdmin}
          onClose={() => setMovementModal((prev) => ({ ...prev, open: false }))}
          onSubmit={handleCreateMovement}
          onOpenCategoryManager={() => setCategoryManagerOpen(true)}
        />

        <TransferModal
          open={transferOpen}
          exchangeRate={summary.exchangeRateVesPerUsd}
          onClose={() => setTransferOpen(false)}
          onSubmit={handleCreateTransfer}
        />

        <CategoryManagerModal
          open={categoryManagerOpen && isSimAdmin}
          categories={categories}
          onClose={() => setCategoryManagerOpen(false)}
          onCreateCategory={handleCreateCategory}
          onUpdateCategory={handleUpdateCategory}
        />

        <MovementDetailModal
          movement={selectedMovement}
          canVoidMovements={isSimAdmin}
          onClose={() => setSelectedMovement(null)}
          onRequestVoid={setMovementToVoid}
          onPreviewReceipt={() => onNotify('Sandbox', 'No hay archivos reales en Sandbox.', 'info')}
        />

        <VoidMovementModal
          movement={movementToVoid}
          onClose={() => setMovementToVoid(null)}
          onConfirmVoid={handleVoid}
        />

        <ArqueoReceiptModal
          arqueo={selectedArqueo}
          companyName={`${sandboxConfig.nombreNegocio} (SANDBOX)`}
          cashRegisterName={sandboxConfig.subtituloNegocio}
          onClose={() => setSelectedArqueo(null)}
        />
      </div>
    </OverrideSystemConfigProvider>
  );
}
