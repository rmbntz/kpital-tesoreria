import { ArrowLeftRight, Ban, Bell, ClipboardCheck, Loader2, Send, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import type { AlertSettings, AlertSettingsPatch } from '../../types/cash';

interface TelegramSettingsModalProps {
  open: boolean;
  settings: AlertSettings;
  onClose: () => void;
  onUpdate: (patch: AlertSettingsPatch) => Promise<void>;
}

interface ToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  busy: boolean;
  icon: React.ReactNode;
  onToggle: () => void;
}

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  busy,
  icon,
  onToggle,
}: ToggleRowProps) {
  return (
    <div
      className={`flex items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 transition-opacity ${
        disabled ? 'opacity-55' : ''
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-slate-600 shadow-2xs">
          {icon}
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-800">{label}</p>
          <p className="text-xs text-slate-500">{description}</p>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled || busy}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#00B19D]/40 disabled:cursor-not-allowed ${
          checked ? 'bg-[#00B19D]' : 'bg-slate-300'
        }`}
      >
        <span
          className={`pointer-events-none inline-flex h-5 w-5 transform items-center justify-center rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        >
          {busy && <Loader2 className="h-3 w-3 animate-spin text-[#00B19D]" />}
        </span>
      </button>
    </div>
  );
}

export function TelegramSettingsModal({
  open,
  settings,
  onClose,
  onUpdate,
}: TelegramSettingsModalProps) {
  const [busyKey, setBusyKey] = useState<keyof AlertSettingsPatch | null>(null);

  if (!open) return null;

  const toggle = async (key: keyof AlertSettingsPatch, nextValue: boolean) => {
    setBusyKey(key);
    try {
      await onUpdate({ [key]: nextValue });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-[#E2E8F0] px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Send className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Notificaciones por Telegram
              </h2>
              <p className="text-xs text-slate-500">
                Alertas en tiempo real sin duplicados
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-4 sm:p-6">
          {/* Interruptor general */}
          <div
            className={`flex items-center justify-between gap-4 rounded-xl border px-4 py-3.5 ${
              settings.telegramEnabled
                ? 'border-[#99E0D7] bg-[#E6F7F5]'
                : 'border-[#E2E8F0] bg-slate-50'
            }`}
          >
            <div className="flex items-center gap-3">
              <Bell
                className={`h-5 w-5 ${
                  settings.telegramEnabled ? 'text-[#008575]' : 'text-slate-400'
                }`}
              />
              <div>
                <p className="text-sm font-bold text-slate-900">
                  Interruptor general
                </p>
                <p className="text-xs text-slate-600">
                  {settings.telegramEnabled
                    ? 'Bot de Telegram activo'
                    : 'Todas las alertas pausadas'}
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.telegramEnabled}
              disabled={busyKey === 'telegramEnabled'}
              onClick={() => void toggle('telegramEnabled', !settings.telegramEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#00B19D]/40 disabled:cursor-not-allowed ${
                settings.telegramEnabled ? 'bg-[#00B19D]' : 'bg-slate-300'
              }`}
            >
              <span
                className={`pointer-events-none inline-flex h-5 w-5 transform items-center justify-center rounded-full bg-white shadow transition-transform ${
                  settings.telegramEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              >
                {busyKey === 'telegramEnabled' && (
                  <Loader2 className="h-3 w-3 animate-spin text-[#00B19D]" />
                )}
              </span>
            </button>
          </div>

          {/* 4 toggles por tipo de evento */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Eventos notificados
            </p>

            <ToggleRow
              label="Movimientos"
              description="Entradas y salidas manuales (1 alerta por registro)"
              checked={settings.notifyMovements}
              disabled={!settings.telegramEnabled}
              busy={busyKey === 'notifyMovements'}
              icon={<Wallet className="h-4 w-4 text-emerald-600" />}
              onToggle={() => void toggle('notifyMovements', !settings.notifyMovements)}
            />

            <ToggleRow
              label="Traslados"
              description="Canjes y traslados (1 sola alerta consolidada)"
              checked={settings.notifyTransfers}
              disabled={!settings.telegramEnabled}
              busy={busyKey === 'notifyTransfers'}
              icon={<ArrowLeftRight className="h-4 w-4 text-sky-600" />}
              onToggle={() => void toggle('notifyTransfers', !settings.notifyTransfers)}
            />

            <ToggleRow
              label="Anulaciones"
              description="Movimientos anulados con motivo obligatorio"
              checked={settings.notifyVoids}
              disabled={!settings.telegramEnabled}
              busy={busyKey === 'notifyVoids'}
              icon={<Ban className="h-4 w-4 text-amber-600" />}
              onToggle={() => void toggle('notifyVoids', !settings.notifyVoids)}
            />

            <ToggleRow
              label="Arqueos"
              description="Cierres de caja (1 alerta, sin spam por ajustes)"
              checked={settings.notifyArqueos}
              disabled={!settings.telegramEnabled}
              busy={busyKey === 'notifyArqueos'}
              icon={<ClipboardCheck className="h-4 w-4 text-[#008575]" />}
              onToggle={() => void toggle('notifyArqueos', !settings.notifyArqueos)}
            />
          </div>

          <p className="rounded-xl bg-[#F8FAFC] px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-500">
            Las alertas se ejecutan en segundo plano mediante una Supabase Edge Function segura. Si Telegram no responde, ninguna operación financiera se bloquea.
          </p>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#E2E8F0] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#00B19D] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#009A88]"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
