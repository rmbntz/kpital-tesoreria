import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  EyeOff,
  Lock,
  Printer,
  RotateCcw,
  Scale,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSystemConfig } from '../../context/SystemConfigContext';
import type {
  ArqueoItemInput,
  ArqueoRecord,
  Casilla,
  CreateArqueoInput,
  DenominationLine,
} from '../../types/cash';
import { getDenominationsForCurrency } from '../../types/cash';
import { getCasillaColorStyle, getCasillaIcon } from '../../utils/casillaStyle';
import {
  addMoney,
  formatCurrency,
  formatExchangeRate,
  formatWithSymbol,
  mulMoney,
  parseMoneyInput,
  round2,
  toUsdByRate,
} from '../../utils/format';
import { ArqueoStatusBadge } from '../ui/Badge';

interface ArqueoViewProps {
  exchangeRate: number;
  activeUserName: string;
  canEditResponsible: boolean;
  canViewArqueoHistory: boolean;
  onSubmitArqueo: (input: CreateArqueoInput) => Promise<ArqueoRecord>;
  onOpenReceipt: (record: ArqueoRecord) => void;
  onGoToReports: () => void;
}

type CountsMap = Record<string, string>;

interface CasillaDraft {
  counts: CountsMap;
  loose: string;
  directAmount: string;
  reference: string;
}

function emptyDraft(cas: Casilla): CasillaDraft {
  const denoms = getDenominationsForCurrency(cas.monedaCodigo);
  const counts: CountsMap = {};
  for (const d of denoms) counts[String(d)] = '';
  return { counts, loose: '', directAmount: '', reference: '' };
}

function computeDraftTotal(cas: Casilla, draft: CasillaDraft): {
  total: number;
  billsTotal: number;
  loose: number;
  lines: DenominationLine[];
} {
  if (!cas.usaCalculadoraBilletes) {
    return {
      total: parseMoneyInput(draft.directAmount),
      billsTotal: 0,
      loose: 0,
      lines: [],
    };
  }

  const denoms = getDenominationsForCurrency(cas.monedaCodigo);
  const lines: DenominationLine[] = [];
  let billsTotal = 0;

  for (const denom of denoms) {
    const raw = draft.counts[String(denom)] ?? '';
    const qty = Math.max(0, Math.floor(Number(raw) || 0));
    const subtotal = mulMoney(qty, denom);
    billsTotal = addMoney(billsTotal, subtotal);
    if (qty > 0) {
      lines.push({ denomination: denom, count: qty, subtotal });
    }
  }

  const loose = parseMoneyInput(draft.loose);
  return {
    total: addMoney(billsTotal, loose),
    billsTotal,
    loose,
    lines,
  };
}

export function ArqueoView({
  exchangeRate,
  activeUserName,
  canEditResponsible,
  canViewArqueoHistory,
  onSubmitArqueo,
  onOpenReceipt,
  onGoToReports,
}: ArqueoViewProps) {
  const { activeCasillas, getCurrencyByCode } = useSystemConfig();

  const arqueableCasillas = useMemo(
    () => activeCasillas.filter((c) => c.incluirEnArqueo),
    [activeCasillas]
  );

  const [drafts, setDrafts] = useState<Record<string, CasillaDraft>>({});
  const [responsible, setResponsible] = useState(activeUserName);
  const [note, setNote] = useState('');
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closedRecord, setClosedRecord] = useState<ArqueoRecord | null>(null);

  useEffect(() => {
    setResponsible(activeUserName);
  }, [activeUserName]);

  useEffect(() => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const cas of arqueableCasillas) {
        if (!next[cas.id]) next[cas.id] = emptyDraft(cas);
      }
      return next;
    });
  }, [arqueableCasillas]);

  const updateDraft = (casId: string, updater: (prev: CasillaDraft) => CasillaDraft) => {
    const cas = arqueableCasillas.find((c) => c.id === casId);
    if (!cas) return;
    setDrafts((prev) => ({
      ...prev,
      [casId]: updater(prev[casId] ?? emptyDraft(cas)),
    }));
  };

  const computed = useMemo(() => {
    let totalUsd = 0;
    const byId: Record<
      string,
      { total: number; billsTotal: number; loose: number; lines: DenominationLine[]; symbol: string; rate: number }
    > = {};

    for (const cas of arqueableCasillas) {
      const cur = getCurrencyByCode(cas.monedaCodigo);
      const symbol = cur?.simbolo ?? '$';
      const rate = cas.monedaCodigo === 'VES' ? exchangeRate : cur?.tasaPorUsd ?? 1;
      const calc = computeDraftTotal(cas, drafts[cas.id] ?? emptyDraft(cas));
      byId[cas.id] = { ...calc, symbol, rate };
      totalUsd = addMoney(totalUsd, toUsdByRate(calc.total, cas.monedaCodigo, rate));
    }
    return { byId, totalUsd: round2(totalUsd) };
  }, [arqueableCasillas, drafts, getCurrencyByCode, exchangeRate]);

  const handleReset = () => {
    const next: Record<string, CasillaDraft> = {};
    for (const cas of arqueableCasillas) next[cas.id] = emptyDraft(cas);
    setDrafts(next);
    setNote('');
    setConfirmStep(false);
    setError(null);
    setClosedRecord(null);
  };

  const handleConfirmClose = async () => {
    setError(null);
    const effectiveResponsible = canEditResponsible ? responsible.trim() : activeUserName;
    if (!effectiveResponsible) {
      setError('Indica el nombre del responsable del conteo.');
      setConfirmStep(false);
      return;
    }

    const items: ArqueoItemInput[] = arqueableCasillas.map((cas) => {
      const draft = drafts[cas.id] ?? emptyDraft(cas);
      const calc = computed.byId[cas.id];
      return {
        casillaId: cas.id,
        countedAmount: round2(calc?.total ?? 0),
        denominations: cas.usaCalculadoraBilletes ? calc?.lines : undefined,
        looseAmount: cas.usaCalculadoraBilletes ? calc?.loose : undefined,
        reference: draft.reference.trim() || undefined,
      };
    });

    setSubmitting(true);
    try {
      const record = await onSubmitArqueo({
        createdBy: effectiveResponsible,
        note: note.trim() || 'Arqueo ciego de caja única',
        items,
      });
      setClosedRecord(record);
      setConfirmStep(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar el arqueo.');
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  // Result view (revealed ONLY after confirming close)
  if (closedRecord) {
    const isBalanced = closedRecord.overallStatus === 'CUADRADO';
    const isMixed = closedRecord.overallStatus === 'MIXTO';
    const isShortage = closedRecord.overallStatus === 'FALTANTE';

    return (
      <div className="space-y-6">
        <section
          className={`rounded-2xl border p-6 shadow-xs ${
            isMixed
              ? 'border-amber-300 bg-amber-50'
              : isShortage
              ? 'border-rose-200 bg-[#FFF1F2]'
              : 'border-emerald-200 bg-[#ECFDF5]'
          }`}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                  isMixed
                    ? 'bg-amber-200/70 text-amber-800'
                    : isShortage
                    ? 'bg-rose-200/70 text-[#E11D48]'
                    : 'bg-emerald-200/70 text-[#059669]'
                }`}
              >
                {isBalanced ? (
                  <CheckCircle2 className="h-6 w-6" />
                ) : isMixed ? (
                  <AlertTriangle className="h-6 w-6" />
                ) : (
                  <Scale className="h-6 w-6" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {isMixed
                      ? 'Arqueo con Descuadres (Mixto)'
                      : isBalanced
                      ? `Arqueo ${closedRecord.folio} Cuadrado`
                      : isShortage
                      ? `Arqueo ${closedRecord.folio} con Faltante`
                      : `Arqueo ${closedRecord.folio} con Sobrante`}
                  </h2>
                  <ArqueoStatusBadge status={closedRecord.overallStatus} />
                </div>
                <p className="mt-1 text-xs text-slate-700">
                  {closedRecord.adjustmentsCount === 0
                    ? 'El dinero contado coincidió exactamente con el sistema en todas las casillas arqueadas.'
                    : closedRecord.adjustmentsCount === 1
                    ? 'Se generó automáticamente 1 movimiento AJUSTE_ARQUEO para cuadrar el saldo.'
                    : `Se generaron automáticamente ${closedRecord.adjustmentsCount} movimientos AJUSTE_ARQUEO para cuadrar el saldo.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onOpenReceipt(closedRecord)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-800 border border-slate-200 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4 text-[#008575]" />
                Ver / Imprimir Acta
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00B19D] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#009B89]"
              >
                <RotateCcw className="h-4 w-4" />
                Nuevo Arqueo
              </button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-white/90 p-3.5 border border-white">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Esperado (USD eq.)</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(closedRecord.totalExpectedUsd, 'USD')}
              </p>
            </div>
            <div className="rounded-xl bg-white/90 p-3.5 border border-white">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Contado (USD eq.)</p>
              <p className="mt-1 text-xl font-extrabold text-slate-900 tabular-nums">
                {formatCurrency(closedRecord.totalCountedUsd, 'USD')}
              </p>
            </div>
            <div className="rounded-xl bg-white/90 p-3.5 border border-white">
              <p className="text-[11px] font-semibold uppercase text-slate-500">Diferencia Neta (USD eq.)</p>
              <p
                className={`mt-1 text-xl font-extrabold tabular-nums ${
                  isMixed
                    ? 'text-amber-700'
                    : closedRecord.totalDifferenceUsd < 0
                    ? 'text-[#E11D48]'
                    : 'text-[#059669]'
                }`}
              >
                {formatCurrency(closedRecord.totalDifferenceUsd, 'USD', true)}
              </p>
            </div>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                  <th className="px-5 py-3">Casilla</th>
                  <th className="px-4 py-3 text-right">Saldo Sistema</th>
                  <th className="px-4 py-3 text-right">Saldo Contado</th>
                  <th className="px-4 py-3 text-right">Diferencia</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-5 py-3">Ajuste Automático</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {closedRecord.items.map((item) => {
                  const short = item.difference < 0;
                  return (
                    <tr key={item.casillaId}>
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {item.casillaNombre}
                        <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                          {item.currencyCode}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right text-slate-700 tabular-nums">
                        {formatWithSymbol(item.expectedAmount, item.currencySymbol)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums">
                        {formatWithSymbol(item.countedAmount, item.currencySymbol)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-bold tabular-nums ${
                          short ? 'text-[#E11D48]' : 'text-[#059669]'
                        }`}
                      >
                        {formatWithSymbol(item.difference, item.currencySymbol, true)}
                      </td>
                      <td className="px-4 py-3.5">
                        <ArqueoStatusBadge status={item.status} />
                      </td>
                      <td className="px-5 py-3.5 text-slate-500">
                        {item.adjustmentMovementFolio ? (
                          <span className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                            {item.adjustmentMovementFolio}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {canViewArqueoHistory && (
            <div className="flex justify-end border-t border-[#E2E8F0] px-5 py-3.5">
              <button
                type="button"
                onClick={onGoToReports}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#008575] hover:underline"
              >
                Ver historial completo de arqueos
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Blind rule banner */}
      <section className="flex flex-col gap-3 rounded-2xl border border-[#99E0D7] bg-[#E6F7F5]/65 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#008575] shadow-xs">
            <EyeOff className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">Arqueo Ciego Activo</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#008575] border border-[#99E0D7]">
                <ShieldCheck className="h-3 w-3" />
                Saldos ocultos
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-600">
              Por seguridad, el sistema <strong>no muestra cuánto dinero espera</strong>. Se incluyen únicamente las {arqueableCasillas.length} casillas activas marcadas para arqueo diario.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-[#99E0D7] bg-white px-3 py-2 text-xs font-semibold text-[#008575] hover:bg-[#E6F7F5] sm:self-center shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Limpiar conteo
        </button>
      </section>

      {arqueableCasillas.length === 0 ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-800">
          No hay casillas activas con <strong>&ldquo;Incluir en Arqueo Diario&rdquo;</strong> habilitado. Actívalo desde <strong>Configuración</strong>.
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          {arqueableCasillas.map((cas) => {
            const Icon = getCasillaIcon(cas.icono);
            const style = getCasillaColorStyle(cas.color);
            const draft = drafts[cas.id] ?? emptyDraft(cas);
            const calc = computed.byId[cas.id];
            const denoms = getDenominationsForCurrency(cas.monedaCodigo);
            const symbol = calc?.symbol ?? '$';

            return (
              <section
                key={cas.id}
                className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6 flex flex-col gap-4"
              >
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
                  <div className="flex items-center gap-3">
                    <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${style.iconBg}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{cas.nombre}</h3>
                      <p className="text-xs text-slate-500">
                        {cas.usaCalculadoraBilletes ? 'Calculadora de billetes' : 'Conteo numérico directo'} · {cas.monedaCodigo}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      Subtotal contado
                    </p>
                    <p className="text-lg font-extrabold text-slate-900 tabular-nums">
                      {formatWithSymbol(calc?.total ?? 0, symbol)}
                    </p>
                  </div>
                </div>

                {cas.usaCalculadoraBilletes ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      <Calculator className="h-3.5 w-3.5" />
                      Cantidad por denominación
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {denoms.map((denom) => {
                        const raw = draft.counts[String(denom)] ?? '';
                        const qty = Math.max(0, Math.floor(Number(raw) || 0));
                        const sub = mulMoney(qty, denom);
                        return (
                          <div
                            key={denom}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"
                          >
                            <span className="text-xs font-bold text-slate-700 tabular-nums">
                              {symbol} {denom}
                            </span>
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                inputMode="numeric"
                                placeholder="0"
                                value={raw}
                                onChange={(e) => {
                                  if (!/^[0-9]*$/.test(e.target.value)) return;
                                  updateDraft(cas.id, (prev) => ({
                                    ...prev,
                                    counts: { ...prev.counts, [String(denom)]: e.target.value },
                                  }));
                                }}
                                className="w-16 rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-center text-xs font-bold text-slate-900 tabular-nums focus:border-[#00B19D] focus:outline-none"
                              />
                              <span className="w-16 text-right text-[11px] font-semibold text-slate-500 tabular-nums">
                                {formatWithSymbol(sub, symbol)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="pt-1">
                      <label className="mb-1 block text-xs font-semibold text-slate-500">
                        Monedas / pico adicional ({cas.monedaCodigo})
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={draft.loose}
                        onChange={(e) => {
                          if (!/^[0-9]*[.,]?[0-9]{0,2}$/.test(e.target.value)) return;
                          updateDraft(cas.id, (prev) => ({ ...prev, loose: e.target.value }));
                        }}
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm font-semibold text-slate-900 tabular-nums focus:border-[#00B19D] focus:outline-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Monto contado ({cas.monedaCodigo})
                      </label>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-slate-400">
                          {symbol}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0.00"
                          value={draft.directAmount}
                          onChange={(e) => {
                            if (!/^[0-9]*[.,]?[0-9]{0,2}$/.test(e.target.value)) return;
                            updateDraft(cas.id, (prev) => ({ ...prev, directAmount: e.target.value }));
                          }}
                          className="w-full rounded-xl border border-[#E2E8F0] bg-white py-3 pl-14 pr-4 text-xl font-bold text-slate-900 tabular-nums focus:border-[#00B19D] focus:outline-none focus:ring-4 focus:ring-[#00B19D]/10"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Referencia <span className="font-normal text-slate-400">(opcional)</span>
                      </label>
                      <input
                        type="text"
                        placeholder="Ej. Cierre / sobre verificado"
                        value={draft.reference}
                        onChange={(e) =>
                          updateDraft(cas.id, (prev) => ({ ...prev, reference: e.target.value }))
                        }
                        className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-[#00B19D] focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Responsable + Observaciones + Submit */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <User className="h-3.5 w-3.5" />
                Responsable del conteo *
              </span>
              {!canEditResponsible && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400">
                  <Lock className="h-3 w-3" />
                  Bloqueado
                </span>
              )}
            </label>
            <input
              type="text"
              readOnly={!canEditResponsible}
              value={canEditResponsible ? responsible : activeUserName}
              onChange={(e) => setResponsible(e.target.value)}
              className={`w-full rounded-xl border border-[#E2E8F0] px-3.5 py-2.5 text-sm font-medium ${
                canEditResponsible
                  ? 'bg-white text-slate-900 focus:border-[#00B19D] focus:outline-none'
                  : 'bg-slate-50 text-slate-500 cursor-not-allowed'
              }`}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Observaciones del cierre
            </label>
            <input
              type="text"
              placeholder="Ej. Cierre turno tarde sin novedades"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00B19D] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {arqueableCasillas.map((cas) => {
              const Icon = getCasillaIcon(cas.icono);
              const calc = computed.byId[cas.id];
              return (
                <span
                  key={cas.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1 font-semibold text-slate-700 tabular-nums"
                >
                  <Icon className="h-3.5 w-3.5 text-slate-400" />
                  {cas.nombre}: {formatWithSymbol(calc?.total ?? 0, calc?.symbol ?? '$')}
                </span>
              );
            })}
          </div>

          <button
            type="button"
            disabled={arqueableCasillas.length === 0}
            onClick={() => {
              setError(null);
              setConfirmStep(true);
            }}
            className="inline-flex items-center gap-2 rounded-2xl bg-[#00B19D] px-6 py-3 text-sm font-bold text-white shadow-md shadow-[#00B19D]/20 hover:bg-[#009B89] disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            Confirmar y Cerrar Arqueo
          </button>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {confirmStep && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px] animate-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="animate-modal-in w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">¿Confirmar conteo ciego?</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Al confirmar se revelará el saldo esperado por el sistema. Si existe faltante o sobrante, se creará automáticamente un movimiento{' '}
                  <strong className="text-slate-700">AJUSTE_ARQUEO</strong> inmutable.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs">
              {arqueableCasillas.map((cas) => {
                const calc = computed.byId[cas.id];
                return (
                  <div key={cas.id} className="flex justify-between">
                    <span className="text-slate-500">{cas.nombre}</span>
                    <strong className="text-slate-900 tabular-nums">
                      {formatWithSymbol(calc?.total ?? 0, calc?.symbol ?? '$')}
                    </strong>
                  </div>
                );
              })}
              <div className="flex justify-between border-t border-[#E2E8F0] pt-2 text-sm">
                <span className="font-semibold text-slate-700">Total contado (USD eq.)</span>
                <strong className="text-[#008575] tabular-nums">
                  {formatCurrency(computed.totalUsd, 'USD')}
                </strong>
              </div>
              <p className="text-[10px] text-slate-400">
                Tasa ref. VES: Bs. {formatExchangeRate(exchangeRate)}
              </p>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmStep(false)}
                className="rounded-xl border border-[#E2E8F0] px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Volver a revisar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmClose()}
                className="rounded-xl bg-[#00B19D] px-4 py-2 text-xs font-bold text-white hover:bg-[#009B89] disabled:opacity-60"
              >
                {submitting ? 'Cerrando...' : 'Sí, cerrar arqueo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
