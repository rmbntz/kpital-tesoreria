import { ArrowLeftRight, Loader2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useSystemConfig } from '../../context/SystemConfigContext';
import type { CreateTransferInput } from '../../types/cash';
import { handleFormEnterAsTab } from '../../utils/enterAsTab';
import {
  computeDestinationAmount,
  computeOriginAmount,
  formatHumanRate,
  resolveExchangeRateRule,
} from '../../utils/exchangeRate';
import { formatExchangeRate, formatWithSymbol, round2, round4 } from '../../utils/format';
import { ConfirmOperationModal } from '../ui/ConfirmOperationModal';

interface TransferModalProps {
  open: boolean;
  exchangeRate: number;
  onClose: () => void;
  onSubmit: (input: CreateTransferInput) => Promise<void>;
}

export function TransferModal({
  open,
  exchangeRate,
  onClose,
  onSubmit,
}: TransferModalProps) {
  const { role } = useAuth();
  const { activeCasillas, getCurrencyByCode, simulatedRole } = useSystemConfig();
  const effectiveRole = simulatedRole ?? role;

  const originCasillas = useMemo(
    () =>
      effectiveRole === 'ADMIN'
        ? activeCasillas
        : activeCasillas.filter((c) => c.operadorPuedeSacar),
    [activeCasillas, effectiveRole]
  );

  const [fromCasillaId, setFromCasillaId] = useState('');
  const [toCasillaId, setToCasillaId] = useState('');
  const [fromAmountRaw, setFromAmountRaw] = useState('');
  const [toAmountRaw, setToAmountRaw] = useState('');
  const [rateRaw, setRateRaw] = useState('1');
  const [lastEditedField, setLastEditedField] = useState<'origen' | 'destino'>('origen');
  const [note, setNote] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      const first = originCasillas[0]?.id ?? '';
      const second = activeCasillas.find((c) => c.id !== first)?.id ?? '';
      setFromCasillaId(first);
      setToCasillaId(second);
      setFromAmountRaw('');
      setToAmountRaw('');
      setLastEditedField('origen');
      setNote('');
      setConfirmOpen(false);
      setError(null);
    }
  }, [open]);

  const fromCas = activeCasillas.find((c) => c.id === fromCasillaId);
  const toCas = activeCasillas.find((c) => c.id === toCasillaId);
  const fromCur = getCurrencyByCode(fromCas?.monedaCodigo);
  const toCur = getCurrencyByCode(toCas?.monedaCodigo);

  const fromCode = fromCas?.monedaCodigo ?? 'USD';
  const toCode = toCas?.monedaCodigo ?? 'USD';
  const fromSymbol = fromCur?.simbolo ?? '$';
  const toSymbol = toCur?.simbolo ?? '$';

  const fromRatePerUsd = fromCode === 'VES' ? exchangeRate : fromCur?.tasaPorUsd ?? 1;
  const toRatePerUsd = toCode === 'VES' ? exchangeRate : toCur?.tasaPorUsd ?? 1;

  // Regla de tasa humana legible:
  // - Misma moneda: 1:1
  // - Par con USD: siempre "1 USD = X [otra]"
  // - Par sin USD: siempre "1 [fuerte] = X [debil]" (tasa >= 1)
  const rateRule = useMemo(
    () =>
      resolveExchangeRateRule({
        fromCode,
        fromSymbol,
        fromRatePerUsd,
        toCode,
        toSymbol,
        toRatePerUsd,
      }),
    [fromCode, fromSymbol, fromRatePerUsd, toCode, toSymbol, toRatePerUsd]
  );

  // Precargar la tasa legible al cambiar origen/destino o invertir (⇄) y mantener montos sincronizados
  useEffect(() => {
    if (!open || !fromCas || !toCas) return;
    const nextRate = rateRule.defaultRate;
    setRateRaw(String(nextRate));

    if (lastEditedField === 'destino') {
      const toVal = Number(toAmountRaw.replace(',', '.'));
      if (Number.isFinite(toVal) && toVal > 0) {
        setFromAmountRaw(String(computeOriginAmount(toVal, nextRate, rateRule)));
      } else {
        setFromAmountRaw('');
      }
    } else {
      const fromVal = Number(fromAmountRaw.replace(',', '.'));
      if (Number.isFinite(fromVal) && fromVal > 0) {
        setToAmountRaw(String(computeDestinationAmount(fromVal, nextRate, rateRule.operation)));
      } else {
        setToAmountRaw('');
      }
    }
  }, [open, fromCasillaId, toCasillaId, rateRule.defaultRate, rateRule.operation]);

  if (!open) return null;

  const parseNum = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  };

  // Editar monto que sale -> recalcula monto que entra usando la tasa actual
  const handleFromAmountChange = (raw: string) => {
    if (!/^[0-9]*[.,]?[0-9]{0,2}$/.test(raw)) return;
    setFromAmountRaw(raw);
    setLastEditedField('origen');
    if (!raw.trim()) {
      setToAmountRaw('');
      return;
    }
    const fromVal = parseNum(raw);
    const rateVal = rateRule.sameCurrency ? 1 : parseNum(rateRaw);
    if (fromVal > 0 && rateVal > 0) {
      setToAmountRaw(String(computeDestinationAmount(fromVal, rateVal, rateRule.operation)));
    } else {
      setToAmountRaw('');
    }
  };

  // Editar tasa -> recalcula según el último campo de monto editado
  const handleRateChange = (raw: string) => {
    if (!/^[0-9]*[.,]?[0-9]{0,4}$/.test(raw)) return;
    setRateRaw(raw);
    const rateVal = parseNum(raw);
    if (lastEditedField === 'destino') {
      const toVal = parseNum(toAmountRaw);
      if (toVal > 0 && rateVal > 0) {
        setFromAmountRaw(String(computeOriginAmount(toVal, rateVal, rateRule)));
      } else if (toVal > 0) {
        setFromAmountRaw('');
      }
    } else {
      const fromVal = parseNum(fromAmountRaw);
      if (fromVal > 0 && rateVal > 0) {
        setToAmountRaw(String(computeDestinationAmount(fromVal, rateVal, rateRule.operation)));
      } else if (fromVal > 0) {
        setToAmountRaw('');
      }
    }
  };

  // Editar monto que entra -> recalcula monto que sale usando la tasa actual (NO modifica la tasa)
  const handleToAmountChange = (raw: string) => {
    if (!/^[0-9]*[.,]?[0-9]{0,2}$/.test(raw)) return;
    setToAmountRaw(raw);
    setLastEditedField('destino');
    if (!raw.trim()) {
      setFromAmountRaw('');
      return;
    }
    const toVal = parseNum(raw);
    const rateVal = rateRule.sameCurrency ? 1 : parseNum(rateRaw);
    if (toVal > 0 && rateVal > 0) {
      setFromAmountRaw(String(computeOriginAmount(toVal, rateVal, rateRule)));
    } else {
      setFromAmountRaw('');
    }
  };

  const handleSwap = () => {
    if (!toCas) return;
    if (effectiveRole !== 'ADMIN' && !toCas.operadorPuedeSacar) return;
    setFromCasillaId(toCasillaId);
    setToCasillaId(fromCasillaId);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const fromAmount = parseNum(fromAmountRaw);
    const toAmount = parseNum(toAmountRaw);
    const rate = rateRule.sameCurrency ? 1 : parseNum(rateRaw);

    if (!fromCas || !toCas || fromCas.id === toCas.id) {
      setError('Selecciona dos casillas distintas.');
      return;
    }
    if (fromAmount <= 0 || toAmount <= 0) {
      setError('Los montos de origen y destino deben ser mayores a 0.');
      return;
    }
    if (rate <= 0) {
      setError('La tasa de cambio debe ser mayor a 0.');
      return;
    }

    setConfirmOpen(true);
  };

  const executeSubmit = async () => {
    if (!fromCas || !toCas) return;
    const fromAmount = parseNum(fromAmountRaw);
    const toAmount = parseNum(toAmountRaw);
    const rate = rateRule.sameCurrency ? 1 : parseNum(rateRaw);

    setSubmitting(true);
    try {
      await onSubmit({
        fromCasillaId: fromCas.id,
        fromAmount: round2(fromAmount),
        toCasillaId: toCas.id,
        toAmount: round2(toAmount),
        exchangeRate: round4(rate),
        note: note.trim() || undefined,
      });
      setConfirmOpen(false);
      onClose();
    } catch (err) {
      setConfirmOpen(false);
      setError(err instanceof Error ? err.message : 'No se pudo registrar el traslado.');
    } finally {
      setSubmitting(false);
    }
  };

  const currentRateNum = rateRule.sameCurrency ? 1 : parseNum(rateRaw);
  const formattedRateValue = formatExchangeRate(
    currentRateNum > 0 ? currentRateNum : rateRule.defaultRate,
    currentRateNum > 0 && Math.abs(currentRateNum - Math.round(currentRateNum * 100) / 100) >= 0.0001
      ? 4
      : 2
  );
  const explicitRateText = formatHumanRate(
    currentRateNum > 0 ? currentRateNum : rateRule.defaultRate,
    rateRule.baseCode,
    rateRule.quoteCode
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      <div className="animate-modal-in flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Canje / Traslado Interno</h2>
              <p className="text-xs text-slate-500">
                Mueve fondos entre casillas sin alterar ingresos ni gastos
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          onKeyDown={handleFormEnterAsTab}
          className="overflow-y-auto px-6 py-5 space-y-4"
        >
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Sale de (Origen)
              </label>
              <select
                value={fromCasillaId}
                onChange={(e) => {
                  const next = e.target.value;
                  setFromCasillaId(next);
                  if (next === toCasillaId) {
                    const fallback = activeCasillas.find((c) => c.id !== next);
                    if (fallback) setToCasillaId(fallback.id);
                  }
                }}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-[#00B19D] focus:outline-none"
              >
                {originCasillas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre} ({c.monedaCodigo})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSwap}
              className="mb-0.5 flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-slate-600 hover:border-[#99E0D7] hover:bg-[#E6F7F5] hover:text-[#008575]"
              title="Invertir origen y destino"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Entra a (Destino)
              </label>
              <select
                value={toCasillaId}
                onChange={(e) => setToCasillaId(e.target.value)}
                className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-[#00B19D] focus:outline-none"
              >
                {activeCasillas
                  .filter((c) => c.id !== fromCasillaId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre} ({c.monedaCodigo})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {!rateRule.sameCurrency ? (
            <div className="space-y-1.5 rounded-xl border border-[#99E0D7] bg-[#E6F7F5]/60 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-[#008575]">
                  Tasa (1 {rateRule.baseCode} = X {rateRule.quoteCode})
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={rateRaw}
                  onChange={(e) => handleRateChange(e.target.value)}
                  className="w-28 rounded-lg border border-[#99E0D7] bg-white px-2.5 py-1 text-right text-sm font-bold text-slate-900 tabular-nums focus:border-[#00B19D] focus:outline-none"
                />
              </div>
              <p className="text-[11px] font-medium text-[#006B5E] tabular-nums">
                {rateRule.operation === 'divide'
                  ? `Dividiendo entre ${rateRule.quoteSymbol} ${formattedRateValue} por 1 ${rateRule.baseCode}`
                  : `Multiplicando por ${rateRule.quoteSymbol} ${formattedRateValue} por 1 ${rateRule.baseCode}`}
              </p>
            </div>
          ) : (
            <div className="rounded-xl bg-[#F8FAFC] px-3.5 py-2 text-center text-[11px] font-medium text-slate-500">
              Misma moneda ({fromCode}) — tasa automática <strong>1:1</strong>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Monto que sale ({fromCode})
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-rose-400">
                  {fromSymbol}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={fromAmountRaw}
                  onChange={(e) => handleFromAmountChange(e.target.value)}
                  autoFocus
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white py-2.5 pl-14 pr-3 text-lg font-bold text-[#E11D48] tabular-nums focus:border-[#00B19D] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                Monto que entra ({toCode})
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-emerald-500">
                  {toSymbol}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={toAmountRaw}
                  onChange={(e) => handleToAmountChange(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] bg-white py-2.5 pl-14 pr-3 text-lg font-bold text-[#059669] tabular-nums focus:border-[#00B19D] focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Nota <span className="font-normal text-slate-400">(opcional)</span>
            </label>
            <textarea
              rows={2}
              placeholder="Ej. Reposición de bóveda o cambio de divisas"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full resize-none rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#00B19D] focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2.5 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#E2E8F0] px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !fromCas || !toCas}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Registrar Traslado
            </button>
          </div>
        </form>
      </div>

      <ConfirmOperationModal
        open={confirmOpen}
        title="Confirmar Canje / Traslado"
        tone="sky"
        isSubmitting={submitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={executeSubmit}
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
          <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-2.5">
            <p className="text-[10px] font-bold uppercase text-rose-600">Origen</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-800">
              {fromCas?.nombre}
            </p>
            <p className="mt-0.5 text-sm font-extrabold text-[#E11D48] tabular-nums">
              -{formatWithSymbol(parseNum(fromAmountRaw), fromSymbol)}
            </p>
          </div>
          <ArrowLeftRight className="h-4 w-4 text-sky-600" />
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
            <p className="text-[10px] font-bold uppercase text-emerald-700">Destino</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-slate-800">
              {toCas?.nombre}
            </p>
            <p className="mt-0.5 text-sm font-extrabold text-[#059669] tabular-nums">
              +{formatWithSymbol(parseNum(toAmountRaw), toSymbol)}
            </p>
          </div>
        </div>

        <div className="flex justify-between gap-2 border-t border-[#E2E8F0] pt-2">
          <span className="text-slate-500">Tasa aplicada</span>
          <strong className="text-right text-slate-900 tabular-nums">
            {explicitRateText}
          </strong>
        </div>

        {note.trim() && (
          <div className="flex justify-between gap-2">
            <span className="text-slate-500">Nota</span>
            <span className="text-right font-medium text-slate-700">{note.trim()}</span>
          </div>
        )}
      </ConfirmOperationModal>
    </div>
  );
}
