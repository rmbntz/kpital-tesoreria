import {
  Bell,
  BellOff,
  Check,
  Loader2,
  Save,
  ShieldCheck,
  Store,
  Tags,
  Vault,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSystemConfig } from '../../context/SystemConfigContext';
import type { AlertSettings, SystemConfigPatch } from '../../types/cash';

interface ConfiguracionViewProps {
  alertSettings: AlertSettings;
  categoriesCount: number;
  onOpenCategoryManager: () => void;
  onOpenTelegramModal: () => void;
  onNotify: (title: string, description?: string, tone?: 'success' | 'error' | 'info') => void;
}

interface SwitchRowProps {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
}

function SwitchRow({ label, description, checked, disabled, onToggle }: SwitchRowProps) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onToggle}
        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#00B19D]/40 disabled:cursor-not-allowed disabled:opacity-60 ${
          checked ? 'bg-[#00B19D]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );
}

export function ConfiguracionView({
  alertSettings,
  categoriesCount,
  onOpenCategoryManager,
  onOpenTelegramModal,
  onNotify,
}: ConfiguracionViewProps) {
  const { config, updateConfig } = useSystemConfig();

  const [nombreNegocio, setNombreNegocio] = useState(config.nombreNegocio);
  const [subtituloNegocio, setSubtituloNegocio] = useState(config.subtituloNegocio);
  const [etiquetaUsd, setEtiquetaUsd] = useState(config.etiquetaUsd);
  const [etiquetaVes, setEtiquetaVes] = useState(config.etiquetaVes);
  const [etiquetaBoveda, setEtiquetaBoveda] = useState(config.etiquetaBoveda);

  const [savingIdentity, setSavingIdentity] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [savingPerm, setSavingPerm] = useState<string | null>(null);

  useEffect(() => {
    setNombreNegocio(config.nombreNegocio);
    setSubtituloNegocio(config.subtituloNegocio);
    setEtiquetaUsd(config.etiquetaUsd);
    setEtiquetaVes(config.etiquetaVes);
    setEtiquetaBoveda(config.etiquetaBoveda);
  }, [config]);

  const handleSaveIdentity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreNegocio.trim()) {
      onNotify('Nombre requerido', 'El nombre del negocio no puede estar vacío.', 'error');
      return;
    }
    setSavingIdentity(true);
    setSavedFeedback(false);
    try {
      await updateConfig({
        nombreNegocio: nombreNegocio.trim(),
        subtituloNegocio: subtituloNegocio.trim() || 'Tesorería de Caja Única',
        etiquetaUsd: etiquetaUsd.trim() || 'Efectivo USD',
        etiquetaVes: etiquetaVes.trim() || 'Efectivo VES',
        etiquetaBoveda: etiquetaBoveda.trim() || 'Bóveda',
      });
      setSavedFeedback(true);
      onNotify(
        'Configuración guardada',
        'Los nombres y etiquetas ya se reflejan en toda la aplicación.',
        'success'
      );
      window.setTimeout(() => setSavedFeedback(false), 2500);
    } catch (err) {
      onNotify(
        'Error al guardar',
        err instanceof Error ? err.message : 'Verifica haber ejecutado migration_boveda_config.sql.',
        'error'
      );
    } finally {
      setSavingIdentity(false);
    }
  };

  const handleTogglePermission = async (
    key: 'bovedaEnArqueoOperador' | 'operadorPuedeSacarBoveda',
    nextValue: boolean
  ) => {
    setSavingPerm(key);
    try {
      const patch: SystemConfigPatch = { [key]: nextValue };
      await updateConfig(patch);
      onNotify(
        'Permiso de bóveda actualizado',
        'La regla ya está activa para todos los operadores.',
        'success'
      );
    } catch (err) {
      onNotify(
        'Error al actualizar permiso',
        err instanceof Error ? err.message : 'No se pudo actualizar el permiso.',
        'error'
      );
    } finally {
      setSavingPerm(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Identidad y Nombres (White-Label) */}
      <form
        onSubmit={(e) => void handleSaveIdentity(e)}
        className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6"
      >
        <div className="flex flex-col gap-3 border-b border-[#E2E8F0] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E6F7F5] text-[#008575]">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Identidad y Nombres (White-Label)
              </h2>
              <p className="text-xs text-slate-500">
                Personaliza el nombre del negocio y cómo se llaman tus 3 casillas en toda la app, reportes y Telegram.
              </p>
            </div>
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
              placeholder="Ej. KPITAL"
              maxLength={60}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-2 focus:ring-[#00B19D]/20"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Subtítulo / Nombre de caja
            </label>
            <input
              type="text"
              value={subtituloNegocio}
              onChange={(e) => setSubtituloNegocio(e.target.value)}
              placeholder="Ej. Tesorería de Caja Única"
              maxLength={80}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-2 focus:ring-[#00B19D]/20"
            />
          </div>
        </div>

        <div className="mt-5 border-t border-[#E2E8F0] pt-5">
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-400">
            Nombre visible de las 3 casillas / métodos
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                Casilla USD (EFECTIVO_USD)
              </label>
              <input
                type="text"
                value={etiquetaUsd}
                onChange={(e) => setEtiquetaUsd(e.target.value)}
                placeholder="Efectivo USD"
                maxLength={40}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-2 focus:ring-[#00B19D]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                Casilla VES (EFECTIVO_VES)
              </label>
              <input
                type="text"
                value={etiquetaVes}
                onChange={(e) => setEtiquetaVes(e.target.value)}
                placeholder="Efectivo VES"
                maxLength={40}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-2 focus:ring-[#00B19D]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-600">
                Casilla Bóveda (BOVEDA · USD)
              </label>
              <input
                type="text"
                value={etiquetaBoveda}
                onChange={(e) => setEtiquetaBoveda(e.target.value)}
                placeholder="Bóveda"
                maxLength={40}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 focus:border-[#00B19D] focus:outline-none focus:ring-2 focus:ring-[#00B19D]/20"
              />
            </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-[#E2E8F0] pt-4">
          <button
            type="submit"
            disabled={savingIdentity}
            className="inline-flex items-center gap-2 rounded-xl bg-[#00B19D] px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#00B19D]/20 transition-colors hover:bg-[#009B89] disabled:opacity-60"
          >
            {savingIdentity ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : savedFeedback ? (
              <Check className="h-4 w-4" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {savingIdentity ? 'Guardando...' : savedFeedback ? 'Guardado' : 'Guardar cambios'}
          </button>
        </div>
      </form>

      {/* 2. Permisos de Bóveda (Opcionales) */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-3 border-b border-[#E2E8F0] pb-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
            <Vault className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Permisos de {config.etiquetaBoveda} (Opcionales)
            </h2>
            <p className="text-xs text-slate-500">
              Ambas opciones vienen activadas por defecto. Apágalas solo si deseas restringir el acceso del rol OPERADOR.
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-3">
          <SwitchRow
            label={`Incluir ${config.etiquetaBoveda} en el arqueo del operador`}
            description="Si está encendido, el operador cuenta las 3 casillas al cerrar caja. Si lo apagas, solo contará efectivo USD y VES; la bóveda se arquea únicamente desde una cuenta ADMIN."
            checked={config.bovedaEnArqueoOperador}
            disabled={savingPerm === 'bovedaEnArqueoOperador'}
            onToggle={() =>
              void handleTogglePermission(
                'bovedaEnArqueoOperador',
                !config.bovedaEnArqueoOperador
              )
            }
          />

          <SwitchRow
            label={`Permitir que el operador saque dinero de ${config.etiquetaBoveda}`}
            description="Si está encendido, el operador puede registrar salidas y traslados desde la bóveda. Si lo apagas, el servidor (RLS y RPC) bloqueará salidas desde bóveda para el rol OPERADOR."
            checked={config.operadorPuedeSacarBoveda}
            disabled={savingPerm === 'operadorPuedeSacarBoveda'}
            onToggle={() =>
              void handleTogglePermission(
                'operadorPuedeSacarBoveda',
                !config.operadorPuedeSacarBoveda
              )
            }
          />
        </div>
      </section>

      {/* 3. Administración Centralizada (Categorías + Telegram) */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Tags className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Catálogo de Categorías</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Crea, edita o desactiva las categorías usadas en entradas y salidas ({categoriesCount} registradas).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenCategoryManager}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs font-bold text-slate-700 transition-colors hover:border-[#99E0D7] hover:bg-[#E6F7F5] hover:text-[#008575]"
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
              {alertSettings.telegramEnabled ? (
                <Bell className="h-5 w-5" />
              ) : (
                <BellOff className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  Notificaciones de Telegram
                </h3>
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
                Configura alertas por movimientos, traslados, anulaciones y cierres de arqueo sin duplicados.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenTelegramModal}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-bold text-sky-700 transition-colors hover:bg-sky-100"
          >
            <ShieldCheck className="h-4 w-4" />
            Configurar alertas Telegram
          </button>
        </div>
      </section>
    </div>
  );
}
