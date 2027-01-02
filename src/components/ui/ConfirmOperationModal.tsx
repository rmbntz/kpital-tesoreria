import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

export type ConfirmTone = 'teal' | 'emerald' | 'rose' | 'sky' | 'amber';

interface ConfirmOperationModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  tone?: ConfirmTone;
  confirmLabel?: string;
  cancelLabel?: string;
  isSubmitting?: boolean;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

const TONE_STYLES: Record<ConfirmTone, { iconBg: string; button: string }> = {
  teal: {
    iconBg: 'bg-[#E6F7F5] text-[#008575]',
    button: 'bg-[#00B19D] hover:bg-[#009B89] shadow-[#00B19D]/20',
  },
  emerald: {
    iconBg: 'bg-[#ECFDF5] text-[#059669]',
    button: 'bg-[#059669] hover:bg-[#047857] shadow-emerald-500/20',
  },
  rose: {
    iconBg: 'bg-[#FFF1F2] text-[#E11D48]',
    button: 'bg-[#E11D48] hover:bg-[#BE123C] shadow-rose-500/20',
  },
  sky: {
    iconBg: 'bg-sky-50 text-sky-600',
    button: 'bg-sky-600 hover:bg-sky-700 shadow-sky-500/20',
  },
  amber: {
    iconBg: 'bg-amber-50 text-amber-600',
    button: 'bg-amber-600 hover:bg-amber-700 shadow-amber-500/20',
  },
};

/**
 * Modal de doble verificación antes de ejecutar operaciones financieras o de configuración.
 *
 * Seguridad anti-doble-Enter:
 * - Al abrirse enfoca el botón "Revisar / Volver" (nunca el de confirmar).
 * - Bloquea que la tecla Enter dispare la confirmación automáticamente (exige clic explícito).
 * - La tecla Escape cierra el modal y regresa al formulario conservando los datos.
 */
export function ConfirmOperationModal({
  open,
  title,
  subtitle = 'Verifica los datos antes de confirmar esta operación.',
  tone = 'teal',
  confirmLabel = 'Sí, confirmar y guardar',
  cancelLabel = 'Revisar / Volver',
  isSubmitting = false,
  children,
  onCancel,
  onConfirm,
}: ConfirmOperationModalProps) {
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    // Enfocar SIEMPRE el botón secundario ("Revisar / Volver") para evitar doble Enter accidental
    const timer = window.setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 0);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isSubmitting) {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
        return;
      }

      if (e.key === 'Enter') {
        // Exigir clic explícito en "Sí, confirmar y guardar"; permitir Enter solo en "Revisar / Volver"
        const active = document.activeElement;
        if (active === cancelBtnRef.current) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, isSubmitting, onCancel]);

  if (!open) return null;

  const styles = TONE_STYLES[tone];
  const Icon =
    tone === 'amber' ? AlertTriangle : tone === 'emerald' ? CheckCircle2 : ShieldCheck;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-op-title"
    >
      <div className="animate-modal-in max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${styles.iconBg}`}>
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 id="confirm-op-title" className="text-base font-bold text-slate-900">
              {title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {subtitle}
            </p>
          </div>
        </div>

        {/* Summary card */}
        <div className="mt-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs space-y-2.5">
          {children}
        </div>

        <p className="mt-3 text-center text-[11px] text-slate-400">
          Haz clic explícito para confirmar · Presiona <kbd className="rounded border border-slate-300 bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-600">Esc</kbd> para volver
        </p>

        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelBtnRef}
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void onConfirm()}
            className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${styles.button}`}
          >
            {isSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
