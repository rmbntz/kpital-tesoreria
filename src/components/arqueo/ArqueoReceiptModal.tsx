import { Printer, Wallet, X } from 'lucide-react';
import { useEffect } from 'react';
import type { ArqueoRecord } from '../../types/cash';
import {
  formatCurrency,
  formatDateTime,
  formatExchangeRate,
  formatWithSymbol,
} from '../../utils/format';
import { ArqueoStatusBadge } from '../ui/Badge';

interface ArqueoReceiptModalProps {
  arqueo: ArqueoRecord | null;
  companyName: string;
  cashRegisterName: string;
  onClose: () => void;
}

export function ArqueoReceiptModal({
  arqueo,
  companyName,
  cashRegisterName,
  onClose,
}: ArqueoReceiptModalProps) {
  useEffect(() => {
    if (!arqueo) return;
    document.body.classList.add('printing-receipt');
    return () => {
      document.body.classList.remove('printing-receipt');
    };
  }, [arqueo]);

  if (!arqueo) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px] animate-fade-in"
      role="dialog"
      aria-modal="true"
    >
      <div className="print-receipt animate-modal-in flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
        <div className="no-print flex items-center justify-between border-b border-[#E2E8F0] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
              {arqueo.folio}
            </span>
            <ArqueoStatusBadge status={arqueo.overallStatus} />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00B19D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#009B89]"
            >
              <Printer className="h-4 w-4" />
              Imprimir Comprobante
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Cerrar"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto print:overflow-visible px-6 py-6 sm:px-8 space-y-6">
          <div className="flex flex-col justify-between gap-4 border-b border-[#E2E8F0] pb-5 sm:flex-row sm:items-start">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#00B19D] text-white print:border print:border-slate-300 print:bg-white print:text-slate-900">
                <Wallet className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
                  Comprobante de Arqueo de Caja
                </h2>
                <p className="text-xs font-medium text-slate-600">
                  {companyName} · {cashRegisterName}
                </p>
              </div>
            </div>

            <div className="text-left text-xs text-slate-600 sm:text-right space-y-0.5">
              <p>
                <span className="text-slate-400">Folio:</span>{' '}
                <strong className="text-slate-900">{arqueo.folio}</strong>
              </p>
              <p>
                <span className="text-slate-400">Fecha:</span>{' '}
                <strong className="text-slate-800">{formatDateTime(arqueo.createdAt)}</strong>
              </p>
              <p>
                <span className="text-slate-400">Responsable:</span>{' '}
                <strong className="text-slate-800">{arqueo.createdBy}</strong>
              </p>
              <p>
                <span className="text-slate-400">Tasa ref. VES:</span>{' '}
                <strong className="text-slate-800 tabular-nums">
                  1 USD = Bs. {formatExchangeRate(arqueo.exchangeRateVesPerUsd)}
                </strong>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Saldo en Sistema (USD eq.)
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(arqueo.totalExpectedUsd, 'USD')}
              </p>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Saldo Contado (USD eq.)
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(arqueo.totalCountedUsd, 'USD')}
              </p>
            </div>
            <div
              className={`rounded-xl border p-3.5 ${
                arqueo.overallStatus === 'MIXTO'
                  ? 'border-amber-200 bg-amber-50'
                  : arqueo.totalDifferenceUsd < 0
                  ? 'border-rose-200 bg-[#FFF1F2]'
                  : 'border-emerald-200 bg-[#ECFDF5]'
              }`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                Diferencia Total (USD eq.)
              </p>
              <p
                className={`mt-1 text-xl font-extrabold tabular-nums ${
                  arqueo.overallStatus === 'MIXTO'
                    ? 'text-amber-800'
                    : arqueo.totalDifferenceUsd < 0
                    ? 'text-[#E11D48]'
                    : 'text-[#059669]'
                }`}
              >
                {formatCurrency(arqueo.totalDifferenceUsd, 'USD', true)}
              </p>
            </div>
          </div>

          <div>
            <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              Comparativo por Casilla
            </h3>
            <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                    <th className="px-4 py-2.5">Casilla</th>
                    <th className="px-4 py-2.5 text-right">Saldo Sistema</th>
                    <th className="px-4 py-2.5 text-right">Saldo Contado</th>
                    <th className="px-4 py-2.5 text-right">Diferencia</th>
                    <th className="px-4 py-2.5">Estado / Ajuste</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {arqueo.items.map((item) => {
                    const isShort = item.difference < 0;
                    return (
                      <tr key={item.casillaId}>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {item.casillaNombre}
                          <span className="ml-1 text-[10px] font-normal text-slate-400">
                            {item.currencyCode}
                          </span>
                          {item.reference && (
                            <p className="text-[11px] font-normal text-slate-400">
                              Ref: {item.reference}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-slate-700 tabular-nums">
                          {formatWithSymbol(item.expectedAmount, item.currencySymbol)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums">
                          {formatWithSymbol(item.countedAmount, item.currencySymbol)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold tabular-nums ${
                            isShort ? 'text-[#E11D48]' : 'text-[#059669]'
                          }`}
                        >
                          {formatWithSymbol(item.difference, item.currencySymbol, true)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ArqueoStatusBadge status={item.status} />
                            {item.adjustmentMovementFolio && (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                {item.adjustmentMovementFolio}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {arqueo.items.some(
            (m) => (m.denominations && m.denominations.length > 0) || (m.looseAmount ?? 0) > 0
          ) && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {arqueo.items
                .filter(
                  (m) =>
                    (m.denominations && m.denominations.length > 0) || (m.looseAmount ?? 0) > 0
                )
                .map((m) => (
                  <div
                    key={m.casillaId}
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70 p-4"
                  >
                    <h4 className="mb-2 text-xs font-bold text-slate-800">
                      Desglose de Billetes — {m.casillaNombre}
                    </h4>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] text-[10px] uppercase text-slate-400">
                          <th className="py-1 text-left">Denominación</th>
                          <th className="py-1 text-center">Cant.</th>
                          <th className="py-1 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/60">
                        {(m.denominations ?? []).map((line) => (
                          <tr key={line.denomination}>
                            <td className="py-1 font-medium text-slate-700 tabular-nums">
                              {m.currencySymbol} {line.denomination}
                            </td>
                            <td className="py-1 text-center text-slate-600 tabular-nums">
                              × {line.count}
                            </td>
                            <td className="py-1 text-right font-semibold text-slate-800 tabular-nums">
                              {formatWithSymbol(line.subtotal, m.currencySymbol)}
                            </td>
                          </tr>
                        ))}
                        {(m.looseAmount ?? 0) > 0 && (
                          <tr>
                            <td className="py-1 font-medium text-slate-600" colSpan={2}>
                              Monedas / pico adicional
                            </td>
                            <td className="py-1 text-right font-semibold text-slate-800 tabular-nums">
                              {formatWithSymbol(m.looseAmount ?? 0, m.currencySymbol)}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                ))}
            </div>
          )}

          {arqueo.note && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs">
              <span className="font-bold text-slate-600">Observaciones: </span>
              <span className="text-slate-700">{arqueo.note}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-8 pt-6 text-center text-xs text-slate-500">
            <div className="border-t border-slate-300 pt-2">
              Firma Responsable ({arqueo.createdBy})
            </div>
            <div className="border-t border-slate-300 pt-2">
              Firma Supervisión / Gerencia
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
