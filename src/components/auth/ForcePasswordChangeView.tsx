import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';

interface ForcePasswordChangeViewProps {
  onSuccess: () => void;
}

export function ForcePasswordChangeView({ onSuccess }: ForcePasswordChangeViewProps) {
  const { user, completeRequiredPasswordChange, signOut } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasMinLength = newPassword.length >= 6;
  const passwordsMatch =
    confirmPassword.length > 0 && newPassword === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!hasMinLength) {
      setError('La nueva contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }

    setSubmitting(true);
    try {
      await completeRequiredPasswordChange(newPassword);
      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <div className="w-full max-w-[420px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#00B19D] text-white shadow-md shadow-[#00B19D]/25">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900">
            Actualiza tu contraseña
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Hola <strong className="text-slate-700">{user?.name}</strong>, por seguridad cambia tu clave temporal para continuar.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-7 shadow-sm sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="new-password"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Nueva contraseña
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="new-password"
                  type={showNew ? 'text' : 'password'}
                  required
                  autoFocus
                  placeholder="Mínimo 6 caracteres"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white py-2.5 pl-10 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
                />
                <button
                  type="button"
                  onClick={() => setShowNew((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-600"
                  aria-label={showNew ? 'Ocultar' : 'Mostrar'}
                >
                  {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="confirm-password"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Confirmar contraseña
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="confirm-password"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  placeholder="Repite la nueva contraseña"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white py-2.5 pl-10 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-600"
                  aria-label={showConfirm ? 'Ocultar' : 'Mostrar'}
                >
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* 2 reglas básicas en vivo */}
            <ul className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
              <li className={`flex items-center gap-2 ${hasMinLength ? 'text-[#059669] font-medium' : 'text-slate-500'}`}>
                <CheckCircle2 className={`h-3.5 w-3.5 ${hasMinLength ? 'opacity-100' : 'opacity-40'}`} />
                Mínimo 6 caracteres
              </li>
              <li className={`flex items-center gap-2 ${passwordsMatch ? 'text-[#059669] font-medium' : 'text-slate-500'}`}>
                <CheckCircle2 className={`h-3.5 w-3.5 ${passwordsMatch ? 'opacity-100' : 'opacity-40'}`} />
                Ambas contraseñas coinciden
              </li>
            </ul>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !hasMinLength || !passwordsMatch}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#00B19D] px-4 py-3 text-sm font-bold text-white shadow-sm shadow-[#00B19D]/20 transition-all hover:bg-[#009B89] disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Actualizando...
                </>
              ) : (
                'Guardar nueva contraseña'
              )}
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              Cerrar sesión
            </button>
          </form>
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-400">
          Este aviso solo se mostrará esta única vez.
        </p>
      </div>
    </div>
  );
}
