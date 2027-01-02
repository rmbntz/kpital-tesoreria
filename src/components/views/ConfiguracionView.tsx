import {
  ArrowDown,
  ArrowUp,
  Bell,
  BellOff,
  Check,
  Coins,
  Loader2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Save,
  ShieldCheck,
  Store,
  Tags,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSystemConfig } from '../../context/SystemConfigContext';
import type {
  AlertSettings,
  Casilla,
  CasillaColorKey,
  CasillaIconKey,
} from '../../types/cash';
import { CASILLA_COLOR_KEYS, CASILLA_ICON_KEYS } from '../../types/cash';
import {
  CASILLA_COLOR_STYLES,
  CASILLA_ICON_LABELS,
  getCasillaColorStyle,
  getCasillaIcon,
} from '../../utils/casillaStyle';
import { handleFormEnterAsTab } from '../../utils/enterAsTab';
import { formatExchangeRate, round4 } from '../../utils/format';
import { ConfirmOperationModal } from '../ui/ConfirmOperationModal';

interface ConfiguracionViewProps {
  alertSettings: AlertSettings;
  categoriesCount: number;
  onSyncBcvRate: () => Promise<void>;
  onOpenCategoryManager: () => void;
  onOpenTelegramModal: () => void;
  onAfterCatalogChange?: () => Promise<void>;
  onNotify: (title: string, description?: string, tone?: 'success' | 'error' | 'info') => void;
}

interface SwitchRowProps {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

function SwitchRow({ label, description, checked, onToggle }: SwitchRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-800">{label}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#00B19D]/40 ${
          checked ? 'bg-[#00B19D]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function ConfiguracionView({
  alertSettings,
  categoriesCount,
  onSyncBcvRate,
  onOpenCategoryManager,
  onOpenTelegramModal,
  onAfterCatalogChange,
  onNotify,
}: ConfiguracionViewProps) {
  const {
    config,
    casillas,
    currencies,
    updateConfig,
    upsertCurrency,
    createCasilla,
    updateCasilla,
    reorderCasillas,
  } = useSystemConfig();

  // 1. Identity
  const [nombreNegocio, setNombreNegocio] = useState(config.nombreNegocio);
  const [subtituloNegocio, setSubtituloNegocio] = useState(config.subtituloNegocio);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  // 2. Casilla modal
  const [casillaModalOpen, setCasillaModalOpen] = useState(false);
  const [editingCasilla, setEditingCasilla] = useState<Casilla | null>(null);
  const [cNombre, setCNombre] = useState('');
  const [cMoneda, setCMoneda] = useState('USD');
  const [cIcono, setCIcono] = useState<CasillaIconKey>('Wallet');
  const [cColor, setCColor] = useState<CasillaColorKey>('emerald');
  const [cArqueo, setCArqueo] = useState(true);
  const [cCalc, setCCalc] = useState(false);
  const [cOpSacar, setCOpSacar] = useState(true);
  const [savingCasilla, setSavingCasilla] = useState(false);

  // 3. Currency rates
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [savingRateCode, setSavingRateCode] = useState<string | null>(null);
  const [syncingBcv, setSyncingBcv] = useState(false);
  const [showNewCurrency, setShowNewCurrency] = useState(false);
  const [newCurCode, setNewCurCode] = useState('');
  const [newCurName, setNewCurName] = useState('');
  const [newCurSymbol, setNewCurSymbol] = useState('');
  const [newCurRate, setNewCurRate] = useState('');
  const [savingNewCur, setSavingNewCur] = useState(false);

  // Double-verification state for configuration actions
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'identity' }
    | { kind: 'casilla' }
    | { kind: 'rate'; code: string; parsed: number }
    | { kind: 'newCurrency'; code: string; nombre: string; simbolo: string; rate: number }
    | null
  >(null);

  useEffect(() => {
    setNombreNegocio(config.nombreNegocio);
    setSubtituloNegocio(config.subtituloNegocio);
  }, [config]);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const c of currencies) next[c.codigo] = String(c.tasaPorUsd);
    setRateDrafts(next);
  }, [currencies]);

  const notifyAfterChange = async () => {
    if (onAfterCatalogChange) await onAfterCatalogChange();
  };

  // Identity save (with double verification)
  const handleSaveIdentity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreNegocio.trim()) {
      onNotify('Nombre requerido', 'El nombre del negocio no puede estar vacío.', 'error');
      return;
    }
    setPendingConfirm({ kind: 'identity' });
  };

  const executeSaveIdentity = async () => {
    setSavingIdentity(true);
    try {
      await updateConfig({
        nombreNegocio: nombreNegocio.trim(),
        subtituloNegocio: subtituloNegocio.trim() || 'Tesorería de Caja Única',
      });
      setPendingConfirm(null);
      setSavedFeedback(true);
      onNotify('Identidad actualizada', 'Los cambios ya se reflejan en toda la app.', 'success');
      window.setTimeout(() => setSavedFeedback(false), 2000);
    } catch (err) {
      setPendingConfirm(null);
      onNotify('Error al guardar', err instanceof Error ? err.message : 'Intenta nuevamente.', 'error');
    } finally {
      setSavingIdentity(false);
    }
  };

  // Casilla modal openers
  const openCreateCasilla = () => {
    setEditingCasilla(null);
    setCNombre('');
    setCMoneda(currencies[0]?.codigo ?? 'USD');
    setCIcono('Wallet');
    setCColor('emerald');
    setCArqueo(true);
    setCCalc(false);
    setCOpSacar(true);
    setCasillaModalOpen(true);
  };

  const openEditCasilla = (cas: Casilla) => {
    setEditingCasilla(cas);
    setCNombre(cas.nombre);
    setCMoneda(cas.monedaCodigo);
    setCIcono(cas.icono);
    setCColor(cas.color);
    setCArqueo(cas.incluirEnArqueo);
    setCCalc(cas.usaCalculadoraBilletes);
    setCOpSacar(cas.operadorPuedeSacar);
    setCasillaModalOpen(true);
  };

  const handleSaveCasilla = (e: React.FormEvent) => {
    e.preventDefault();
    if (cNombre.trim().length < 2) {
      onNotify('Nombre inválido', 'Escribe al menos 2 caracteres para la casilla.', 'error');
      return;
    }
    setPendingConfirm({ kind: 'casilla' });
  };

  const executeSaveCasilla = async () => {
    setSavingCasilla(true);
    try {
      if (editingCasilla) {
        await updateCasilla(editingCasilla.id, {
          nombre: cNombre.trim(),
          monedaCodigo: cMoneda,
          icono: cIcono,
          color: cColor,
          incluirEnArqueo: cArqueo,
          usaCalculadoraBilletes: cCalc,
          operadorPuedeSacar: cOpSacar,
        });
        onNotify('Casilla actualizada', `"${cNombre.trim()}" se actualizó en toda la app.`, 'success');
      } else {
        await createCasilla({
          nombre: cNombre.trim(),
          monedaCodigo: cMoneda,
          icono: cIcono,
          color: cColor,
          incluirEnArqueo: cArqueo,
          usaCalculadoraBilletes: cCalc,
          operadorPuedeSacar: cOpSacar,
        });
        onNotify('Casilla creada', `"${cNombre.trim()}" ya está disponible.`, 'success');
      }
      setPendingConfirm(null);
      setCasillaModalOpen(false);
      await notifyAfterChange();
    } catch (err) {
      setPendingConfirm(null);
      onNotify('Error en casilla', err instanceof Error ? err.message : 'No se pudo guardar.', 'error');
    } finally {
      setSavingCasilla(false);
    }
  };

  const handleToggleActive = async (cas: Casilla) => {
    try {
      await updateCasilla(cas.id, { activa: !cas.activa });
      onNotify(
        cas.activa ? 'Casilla desactivada' : 'Casilla reactivada',
        `"${cas.nombre}" conserva todo su historial intacto.`,
        'info'
      );
      await notifyAfterChange();
    } catch (err) {
      onNotify('Error', err instanceof Error ? err.message : 'No se pudo cambiar el estado.', 'error');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const sorted = [...casillas].sort((a, b) => a.orden - b.orden);
    const target = index + direction;
    if (target < 0 || target >= sorted.length) return;
    const [item] = sorted.splice(index, 1);
    sorted.splice(target, 0, item);
    try {
      await reorderCasillas(sorted.map((c) => c.id));
      await notifyAfterChange();
    } catch (err) {
      onNotify('Error al reordenar', err instanceof Error ? err.message : 'Intenta de nuevo.', 'error');
    }
  };

  // Currency rates (with double verification)
  const handleSaveRate = (code: string) => {
    const parsed = Number((rateDrafts[code] ?? '').replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      onNotify('Tasa inválida', 'Ingresa un número positivo.', 'error');
      return;
    }
    setPendingConfirm({ kind: 'rate', code, parsed });
  };

  const executeSaveRate = async (code: string, parsed: number) => {
    const existing = currencies.find((c) => c.codigo === code);
    if (!existing) return;
    setSavingRateCode(code);
    try {
      await upsertCurrency({
        codigo: existing.codigo,
        nombre: existing.nombre,
        simbolo: existing.simbolo,
        tasaPorUsd: round4(parsed),
        esAutomaticaBcv: existing.esAutomaticaBcv,
      });
      setPendingConfirm(null);
      onNotify('Tasa actualizada', `1 USD = ${formatExchangeRate(parsed, 4)} ${existing.simbolo}`, 'success');
      await notifyAfterChange();
    } catch (err) {
      setPendingConfirm(null);
      onNotify('Error al guardar tasa', err instanceof Error ? err.message : 'Intenta de nuevo.', 'error');
    } finally {
      setSavingRateCode(null);
    }
  };

  const handleSyncBcv = async () => {
    setSyncingBcv(true);
    try {
      await onSyncBcvRate();
      await notifyAfterChange();
    } finally {
      setSyncingBcv(false);
    }
  };

  const handleCreateCurrency = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCurCode.trim().toUpperCase();
    const rate = Number(newCurRate.replace(',', '.'));
    if (code.length < 2 || !newCurName.trim() || !newCurSymbol.trim() || !Number.isFinite(rate) || rate <= 0) {
      onNotify('Datos incompletos', 'Completa código, nombre, símbolo y tasa > 0.', 'error');
      return;
    }
    setPendingConfirm({
      kind: 'newCurrency',
      code,
      nombre: newCurName.trim(),
      simbolo: newCurSymbol.trim(),
      rate,
    });
  };

  const executeCreateCurrency = async (input: {
    code: string;
    nombre: string;
    simbolo: string;
    rate: number;
  }) => {
    setSavingNewCur(true);
    try {
      await upsertCurrency({
        codigo: input.code,
        nombre: input.nombre,
        simbolo: input.simbolo,
        tasaPorUsd: round4(input.rate),
      });
      setPendingConfirm(null);
      setNewCurCode('');
      setNewCurName('');
      setNewCurSymbol('');
      setNewCurRate('');
      setShowNewCurrency(false);
      onNotify('Moneda agregada', `${input.code} (${input.simbolo}) ya está disponible para casillas.`, 'success');
      await notifyAfterChange();
    } catch (err) {
      setPendingConfirm(null);
      onNotify('Error al agregar moneda', err instanceof Error ? err.message : 'Intenta de nuevo.', 'error');
    } finally {
      setSavingNewCur(false);
    }
  };

  const sortedCasillas = [...casillas].sort((a, b) => a.orden - b.orden);

  return (
    <div className="space-y-6">
      {/* 1. Identidad del Sistema */}
      <form
        onSubmit={handleSaveIdentity}
        onKeyDown={handleFormEnterAsTab}
        className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6"
      >
        <div className="flex items-center gap-3 border-b border-[#E2E8F0] pb-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E6F7F5] text-[#008575]">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Identidad del Sistema</h2>
            <p className="text-xs text-slate-500">
              Personaliza el nombre y subtítulo visibles en la sidebar, PDFs y comprobantes.
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Nombre del negocio
            </label>
            <input
              type="text"
              value={nombreNegocio}
              onChange={(e) => setNombreNegocio(e.target.value)}
              maxLength={60}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-2 focus:ring-[#00B19D]/20"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Subtítulo / Caja
            </label>
            <input
              type="text"
              value={subtituloNegocio}
              onChange={(e) => setSubtituloNegocio(e.target.value)}
              maxLength={80}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-2 focus:ring-[#00B19D]/20"
            />
          </div>
        </div>

        <div className="mt-5 flex justify-end border-t border-[#E2E8F0] pt-4">
          <button
            type="submit"
            disabled={savingIdentity}
            className="inline-flex items-center gap-2 rounded-xl bg-[#00B19D] px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-[#00B19D]/20 transition-colors hover:bg-[#009B89] disabled:opacity-60"
          >
            {savingIdentity ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : savedFeedback ? (
              <Check className="h-4 w-4" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {savedFeedback ? 'Guardado' : 'Guardar cambios'}
          </button>
        </div>
      </form>

      {/* 2. Gestor de Casillas (Creador Dinámico) */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#E2E8F0] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Casillas Dinámicas ({sortedCasillas.length})
              </h2>
              <p className="text-xs text-slate-500">
                Crea, edita, ordena o desactiva tus casillas. Las casillas con historial nunca se borran.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateCasilla}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#00B19D] px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#009B89]"
          >
            <Plus className="h-4 w-4" />
            Nueva Casilla
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {sortedCasillas.map((cas, idx) => {
            const Icon = getCasillaIcon(cas.icono);
            const colorStyle = getCasillaColorStyle(cas.color);
            const cur = currencies.find((m) => m.codigo === cas.monedaCodigo);
            return (
              <div
                key={cas.id}
                className={`flex flex-col gap-3 rounded-xl border border-[#E2E8F0] px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${
                  cas.activa ? 'bg-white' : 'bg-slate-50 opacity-65'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${colorStyle.iconBg}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 truncate">{cas.nombre}</p>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${colorStyle.badge}`}>
                        {cur?.codigo ?? cas.monedaCodigo} ({cur?.simbolo ?? '$'})
                      </span>
                      {!cas.activa && (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          Inactiva
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                      <span className={cas.incluirEnArqueo ? 'text-[#059669]' : 'text-slate-400'}>
                        {cas.incluirEnArqueo ? '✓ Arqueo diario' : '○ Sin arqueo'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className={cas.usaCalculadoraBilletes ? 'text-sky-600' : 'text-slate-400'}>
                        {cas.usaCalculadoraBilletes ? '✓ Calculadora billetes' : '○ Campo directo'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className={cas.operadorPuedeSacar ? 'text-emerald-600' : 'text-amber-600'}>
                        {cas.operadorPuedeSacar ? '✓ Operador saca' : '🔒 Solo ADMIN saca'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleMove(idx, -1)}
                    className="rounded-lg border border-[#E2E8F0] p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                    title="Subir orden"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === sortedCasillas.length - 1}
                    onClick={() => void handleMove(idx, 1)}
                    className="rounded-lg border border-[#E2E8F0] p-1.5 text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                    title="Bajar orden"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditCasilla(cas)}
                    className="rounded-lg border border-[#E2E8F0] p-1.5 text-slate-600 hover:border-[#99E0D7] hover:bg-[#E6F7F5] hover:text-[#008575]"
                    title="Editar casilla"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleActive(cas)}
                    className={`rounded-lg border p-1.5 transition-colors ${
                      cas.activa
                        ? 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                    }`}
                    title={cas.activa ? 'Desactivar casilla' : 'Reactivar casilla'}
                  >
                    <Power className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Tasas de Cambio Referenciales */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#E2E8F0] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Coins className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tasas de Cambio Referenciales (por 1 USD)
              </h2>
              <p className="text-xs text-slate-500">
                Se usan para consolidar el saldo total en USD y sugerir tasas en canjes entre monedas distintas.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={syncingBcv}
              onClick={() => void handleSyncBcv()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#99E0D7] bg-[#E6F7F5] px-3 py-2 text-xs font-bold text-[#008575] hover:bg-[#d2f2ee] disabled:opacity-60"
            >
              {syncingBcv ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Sincronizar VES (BCV)
            </button>
            <button
              type="button"
              onClick={() => setShowNewCurrency((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Nueva Moneda
            </button>
          </div>
        </div>

        {showNewCurrency && (
          <form
            onSubmit={handleCreateCurrency}
            onKeyDown={handleFormEnterAsTab}
            className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-[#99E0D7] bg-[#E6F7F5]/40 p-4 sm:grid-cols-5"
          >
            <input
              type="text"
              placeholder="Código (ej. BRL)"
              value={newCurCode}
              onChange={(e) => setNewCurCode(e.target.value.toUpperCase())}
              maxLength={10}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold uppercase text-slate-900"
            />
            <input
              type="text"
              placeholder="Nombre (ej. Real)"
              value={newCurName}
              onChange={(e) => setNewCurName(e.target.value)}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="text"
              placeholder="Símbolo (ej. R$)"
              value={newCurSymbol}
              onChange={(e) => setNewCurSymbol(e.target.value)}
              maxLength={8}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-slate-900"
            />
            <input
              type="text"
              inputMode="decimal"
              placeholder="Tasa x 1 USD"
              value={newCurRate}
              onChange={(e) => setNewCurRate(e.target.value)}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs tabular-nums text-slate-900"
            />
            <button
              type="submit"
              disabled={savingNewCur}
              className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-[#00B19D] px-3 py-2 text-xs font-bold text-white hover:bg-[#009B89] sm:col-span-1"
            >
              {savingNewCur ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Agregar
            </button>
          </form>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {currencies.map((cur) => {
            const isBase = cur.codigo === 'USD';
            return (
              <div
                key={cur.codigo}
                className="flex flex-col justify-between gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-sm font-extrabold text-slate-900">{cur.codigo}</span>
                    <span className="ml-1.5 text-xs font-semibold text-slate-400">{cur.simbolo}</span>
                  </div>
                  {cur.esAutomaticaBcv && (
                    <span className="rounded-full bg-[#E6F7F5] px-2 py-0.5 text-[10px] font-bold text-[#008575]">
                      BCV
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 truncate">{cur.nombre}</p>
                {isBase ? (
                  <p className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-bold text-slate-500 tabular-nums">
                    1.0000 (Moneda base)
                  </p>
                ) : (
                  <div className="flex items-center gap-1.5" onKeyDown={handleFormEnterAsTab}>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={rateDrafts[cur.codigo] ?? String(cur.tasaPorUsd)}
                      onChange={(e) =>
                        setRateDrafts((prev) => ({ ...prev, [cur.codigo]: e.target.value }))
                      }
                      className="min-w-0 flex-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900 tabular-nums focus:border-[#00B19D] focus:outline-none"
                    />
                    <button
                      type="button"
                      data-primary-submit="true"
                      disabled={savingRateCode === cur.codigo}
                      onClick={() => handleSaveRate(cur.codigo)}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#00B19D] text-white hover:bg-[#009B89] disabled:opacity-60"
                      title={`Guardar tasa ${cur.codigo}`}
                    >
                      {savingRateCode === cur.codigo ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Categorías y Telegram */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Tags className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Catálogo de Categorías</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Crea, edita o desactiva categorías ({categoriesCount} registradas).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenCategoryManager}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-[#99E0D7] hover:bg-[#E6F7F5] hover:text-[#008575]"
          >
            <Tags className="h-4 w-4" />
            Gestionar categorías
          </button>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                alertSettings.telegramEnabled
                  ? 'bg-sky-50 text-sky-600'
                  : 'bg-slate-100 text-slate-400'
              }`}
            >
              {alertSettings.telegramEnabled ? <Bell className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">Notificaciones de Telegram</h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    alertSettings.telegramEnabled
                      ? 'bg-[#ECFDF5] text-[#059669]'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {alertSettings.telegramEnabled ? 'Activas' : 'Pausadas'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                Alertas por movimientos, traslados, anulaciones y cierres de arqueo.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenTelegramModal}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-bold text-sky-700 hover:bg-sky-100"
          >
            <ShieldCheck className="h-4 w-4" />
            Configurar alertas Telegram
          </button>
        </div>
      </section>

      {/* Modal Crear / Editar Casilla */}
      {casillaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveCasilla}
            onKeyDown={handleFormEnterAsTab}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
              <h3 className="text-base font-bold text-slate-900">
                {editingCasilla ? 'Editar Casilla' : 'Nueva Casilla'}
              </h3>
              <button
                type="button"
                onClick={() => setCasillaModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-500">
                    Nombre *
                  </label>
                  <input
                    type="text"
                    required
                    value={cNombre}
                    onChange={(e) => setCNombre(e.target.value)}
                    placeholder="Ej. Zelle, Caja EUR, Banco Local"
                    className="w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00B19D] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-500">
                    Moneda
                  </label>
                  <select
                    value={cMoneda}
                    onChange={(e) => setCMoneda(e.target.value)}
                    className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none"
                  >
                    {currencies.map((m) => (
                      <option key={m.codigo} value={m.codigo}>
                        {m.codigo} ({m.simbolo}) — {m.nombre}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Icono */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase text-slate-500">
                  Icono
                </label>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {CASILLA_ICON_KEYS.map((key) => {
                    const Icon = getCasillaIcon(key);
                    const selected = cIcono === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCIcono(key)}
                        className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-[10px] font-semibold transition-colors ${
                          selected
                            ? 'border-[#00B19D] bg-[#E6F7F5] text-[#008575]'
                            : 'border-[#E2E8F0] text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {CASILLA_ICON_LABELS[key]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase text-slate-500">
                  Color
                </label>
                <div className="flex flex-wrap gap-2">
                  {CASILLA_COLOR_KEYS.map((key) => {
                    const style = CASILLA_COLOR_STYLES[key];
                    const selected = cColor === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCColor(key)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          selected ? style.selectedRing : 'border-[#E2E8F0] text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <span className={`h-2.5 w-2.5 rounded-full ${style.dot}`} />
                        {style.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3 Switches */}
              <div className="space-y-2 pt-1">
                <SwitchRow
                  label="Incluir en Arqueo Diario"
                  description="Encendido para efectivo diario; apágalo para Bóveda o cuentas digitales."
                  checked={cArqueo}
                  onToggle={() => setCArqueo((v) => !v)}
                />
                <SwitchRow
                  label="Habilitar calculadora de billetes"
                  description="Muestra el conteo rápido por denominaciones en el Arqueo Ciego."
                  checked={cCalc}
                  onToggle={() => setCCalc((v) => !v)}
                />
                <SwitchRow
                  label="Permitir salidas al Operador"
                  description="Si lo apagas, solo el rol ADMIN podrá sacar o trasladar desde esta casilla."
                  checked={cOpSacar}
                  onToggle={() => setCOpSacar((v) => !v)}
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] px-6 py-4">
              <button
                type="button"
                onClick={() => setCasillaModalOpen(false)}
                className="rounded-xl border border-[#E2E8F0] px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingCasilla}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00B19D] px-5 py-2 text-xs font-bold text-white hover:bg-[#009B89] disabled:opacity-60"
              >
                {savingCasilla && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingCasilla ? 'Guardar cambios' : 'Crear casilla'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Doble verificación para cambios de Configuración */}
      <ConfirmOperationModal
        open={pendingConfirm !== null}
        title={
          pendingConfirm?.kind === 'identity'
            ? 'Confirmar cambios de Identidad'
            : pendingConfirm?.kind === 'casilla'
            ? editingCasilla
              ? `Confirmar edición de "${cNombre.trim()}"`
              : `Confirmar nueva casilla "${cNombre.trim()}"`
            : pendingConfirm?.kind === 'rate'
            ? `Confirmar nueva tasa ${pendingConfirm.code}`
            : pendingConfirm?.kind === 'newCurrency'
            ? `Confirmar nueva moneda ${pendingConfirm.code}`
            : 'Confirmar cambios de Configuración'
        }
        tone="teal"
        isSubmitting={
          savingIdentity ||
          savingCasilla ||
          savingRateCode !== null ||
          savingNewCur
        }
        onCancel={() => setPendingConfirm(null)}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          if (pendingConfirm.kind === 'identity') await executeSaveIdentity();
          else if (pendingConfirm.kind === 'casilla') await executeSaveCasilla();
          else if (pendingConfirm.kind === 'rate') {
            await executeSaveRate(pendingConfirm.code, pendingConfirm.parsed);
          } else if (pendingConfirm.kind === 'newCurrency') {
            await executeCreateCurrency(pendingConfirm);
          }
        }}
      >
        {pendingConfirm?.kind === 'identity' && (
          <div className="space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Nombre del negocio</span>
              <strong className="text-slate-900">{nombreNegocio.trim()}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Subtítulo</span>
              <strong className="text-slate-900">
                {subtituloNegocio.trim() || 'Tesorería de Caja Única'}
              </strong>
            </div>
          </div>
        )}

        {pendingConfirm?.kind === 'casilla' && (
          <div className="space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Casilla</span>
              <strong className="text-slate-900">{cNombre.trim()}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Moneda</span>
              <strong className="text-slate-900">{cMoneda}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Arqueo diario</span>
              <strong className="text-slate-900">{cArqueo ? 'Sí' : 'No'}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Calculadora de billetes</span>
              <strong className="text-slate-900">{cCalc ? 'Sí' : 'No'}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Operador puede sacar</span>
              <strong className="text-slate-900">{cOpSacar ? 'Sí' : 'No'}</strong>
            </div>
          </div>
        )}

        {pendingConfirm?.kind === 'rate' && (
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Nueva tasa referencial</span>
            <strong className="text-slate-900 tabular-nums">
              1 USD = {formatExchangeRate(pendingConfirm.parsed, 4)} {pendingConfirm.code}
            </strong>
          </div>
        )}

        {pendingConfirm?.kind === 'newCurrency' && (
          <div className="space-y-1.5">
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Moneda</span>
              <strong className="text-slate-900">
                {pendingConfirm.code} ({pendingConfirm.simbolo}) · {pendingConfirm.nombre}
              </strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500">Tasa inicial</span>
              <strong className="text-slate-900 tabular-nums">
                1 USD = {formatExchangeRate(pendingConfirm.rate, 4)} {pendingConfirm.simbolo}
              </strong>
            </div>
          </div>
        )}
      </ConfirmOperationModal>
    </div>
  );
}
