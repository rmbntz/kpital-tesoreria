import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  EyeOff,
  Lock,
  Minus,
  Plus,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { CashMovement, CashSummary, MovementType } from '../../types/cash';
import { getCasillaColorStyle, getCasillaIcon } from '../../utils/casillaStyle';
import {
  formatCurrency,
  formatExchangeRate,
  formatShortDate,
  formatWithSymbol,
} from '../../utils/format';
import { CasillaBadge, OriginBadge, StatusBadge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';

interface DashboardViewProps {
  summary: CashSummary;
  recentMovements: CashMovement[];
  canViewLiveBalance: boolean;
  onQuickCreate: (type: MovementType) => void;
  onOpenTransfer: () => void;
  onViewAllMovements: () => void;
  onSelectMovement: (movement: CashMovement) => void;
}

export function DashboardView({
  summary,
  recentMovements,
  canViewLiveBalance,
  onQuickCreate,
  onOpenTransfer,
  onViewAllMovements,
  onSelectMovement,
}: DashboardViewProps) {
  return (
    <div className="space-y-6">
      {/* Main Hero Balance + Direct Action Buttons */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-xs sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            {canViewLiveBalance ? (
              <>
                <div className="inline-flex items-center gap-2 rounded-full bg-[#E6F7F5] px-3 py-1 text-xs font-semibold text-[#008575]">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00B19D] opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-[#00B19D]" />
                  </span>
                  Dinero Total Disponible en Tiempo Real
                </div>

                <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums sm:text-5xl">
                    {formatCurrency(summary.totalAvailableUsd, 'USD')}
                  </h2>
                  <span className="text-sm font-semibold text-slate-400">
                    USD eq.
                  </span>
                </div>

                <p className="mt-2 text-xs text-slate-500">
                  Consolidado en {summary.casillas.length} casilla{summary.casillas.length === 1 ? '' : 's'} activa{summary.casillas.length === 1 ? '' : 's'} · Tasa ref.{' '}
                  <span className="font-semibold text-slate-700 tabular-nums">
                    1 USD = Bs. {formatExchangeRate(summary.exchangeRateVesPerUsd)}
                  </span>{' '}
                  · {summary.totalActiveMovements} movimientos activos
                  {summary.totalVoidedMovements > 0
                    ? ` (${summary.totalVoidedMovements} anulado${
                        summary.totalVoidedMovements > 1 ? 's' : ''
                      })`
                    : ''}
                </p>
              </>
            ) : (
              <>
                <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                  <EyeOff className="h-3.5 w-3.5" />
                  Vista Operador · Saldo protegido
                </div>

                <div className="mt-4 flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-extrabold tracking-tight text-slate-400 sm:text-3xl select-none">
                      $ ••••,••
                    </h2>
                    <p className="text-xs text-slate-500">
                      El saldo en tiempo real y el saldo esperado solo son visibles para el rol <strong>ADMIN</strong>.
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap lg:shrink-0">
            <button
              type="button"
              onClick={() => onQuickCreate('ENTRADA')}
              className="group inline-flex items-center justify-center gap-2 rounded-2xl bg-[#00B19D] px-5 py-3 text-sm font-bold text-white shadow-md shadow-[#00B19D]/20 transition-all hover:bg-[#009B89] hover:shadow-lg hover:shadow-[#00B19D]/25 active:scale-[0.98] sm:py-3.5"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/20 transition-transform group-hover:scale-105">
                <Plus className="h-4 w-4 stroke-[2.5]" />
              </span>
              Registrar Entrada
            </button>

            <button
              type="button"
              onClick={() => onQuickCreate('SALIDA')}
              className="group inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-rose-200 bg-[#FFF1F2] px-5 py-3 text-sm font-bold text-[#E11D48] transition-all hover:border-rose-300 hover:bg-rose-100/80 active:scale-[0.98] sm:py-3.5"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-rose-200/60 transition-transform group-hover:scale-105">
                <Minus className="h-4 w-4 stroke-[2.5]" />
              </span>
              Registrar Salida
            </button>

            <button
              type="button"
              onClick={onOpenTransfer}
              className="group inline-flex items-center justify-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-bold text-sky-700 transition-all hover:border-sky-300 hover:bg-sky-100 active:scale-[0.98] sm:py-3.5"
            >
              <ArrowLeftRight className="h-4 w-4" />
              Canje / Traslado
            </button>
          </div>
        </div>

        {/* Dynamic responsive casillas grid */}
        <div className="mt-7 grid grid-cols-1 gap-4 border-t border-[#E2E8F0] pt-6 sm:grid-cols-2 lg:grid-cols-3">
          {summary.casillas.map((bucket) => {
            const Icon = getCasillaIcon(bucket.icono);
            const style = getCasillaColorStyle(bucket.color);
            const isUsd = bucket.currencyCode.toUpperCase() === 'USD';
            return (
              <div
                key={bucket.casillaId}
                className="flex items-center gap-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5 transition-colors hover:border-slate-300"
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.iconBg}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-medium text-slate-500">
                      {bucket.nombre}
                    </p>
                    <span className="shrink-0 text-[10px] font-bold text-slate-400">
                      {bucket.currencyCode}
                    </span>
                  </div>
                  {canViewLiveBalance ? (
                    <>
                      <p
                        className={`truncate text-lg font-bold tracking-tight tabular-nums ${
                          bucket.nativeBalance < 0 ? 'text-[#E11D48]' : 'text-slate-900'
                        }`}
                      >
                        {formatWithSymbol(bucket.nativeBalance, bucket.currencySymbol)}
                      </p>
                      {!isUsd && (
                        <p className="text-[11px] font-medium text-slate-400 tabular-nums">
                          ≈ {formatCurrency(bucket.balanceInUsd, 'USD')} eq.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-lg font-bold tracking-tight text-slate-300 select-none">
                      {bucket.currencySymbol} ••••
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Daily Inflows & Outflows Metrics */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex items-center justify-between rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Entradas Hoy
            </p>
            {canViewLiveBalance ? (
              <>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#059669] tabular-nums sm:text-3xl">
                  {formatCurrency(summary.todayInflowsUsd, 'USD')}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  USD eq. consolidado · solo movimientos activos
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-300 select-none sm:text-3xl">
                  $ ••••,••
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Visible únicamente para ADMIN
                </p>
              </>
            )}
          </div>
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#059669]">
            <TrendingUp className="h-6 w-6" />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Total Salidas Hoy
            </p>
            {canViewLiveBalance ? (
              <>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#E11D48] tabular-nums sm:text-3xl">
                  {formatCurrency(summary.todayOutflowsUsd, 'USD')}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  USD eq. consolidado · {summary.todayMovementsCount} movimiento
                  {summary.todayMovementsCount === 1 ? '' : 's'} hoy
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-300 select-none sm:text-3xl">
                  $ ••••,••
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Visible únicamente para ADMIN
                </p>
              </>
            )}
          </div>
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FFF1F2] text-[#E11D48]">
            <TrendingDown className="h-6 w-6" />
          </div>
        </div>
      </section>

      {/* Last 10 Recent Movements */}
      <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-5 py-4 sm:px-6">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Últimos 10 movimientos recientes
            </h3>
            <p className="text-xs text-slate-500">
              Haz clic en cualquier registro para ver su detalle o auditoría
            </p>
          </div>
          <button
            type="button"
            onClick={onViewAllMovements}
            className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#008575] transition-colors hover:bg-[#E6F7F5]"
          >
            Ver todos
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentMovements.length === 0 ? (
          <EmptyState
            icon={Wallet}
            title="Aún no hay movimientos registrados"
            description="Registra la primera entrada o salida para comenzar a controlar tu saldo en tiempo real."
            action={
              <button
                type="button"
                onClick={() => onQuickCreate('ENTRADA')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00B19D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#009B89]"
              >
                <Plus className="h-3.5 w-3.5" />
                Registrar Entrada
              </button>
            }
          />
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {recentMovements.map((m) => {
              const isIn = m.type === 'ENTRADA';
              const isVoided = m.status === 'ANULADO';
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectMovement(m)}
                  className={`flex w-full items-center gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[#F8FAFC] sm:gap-4 sm:px-6 ${
                    isVoided ? 'opacity-60' : ''
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      isVoided
                        ? 'bg-slate-100 text-slate-400'
                        : isIn
                        ? 'bg-[#ECFDF5] text-[#059669]'
                        : 'bg-[#FFF1F2] text-[#E11D48]'
                    }`}
                  >
                    {isIn ? (
                      <ArrowDownLeft className="h-5 w-5" />
                    ) : (
                      <ArrowUpRight className="h-5 w-5" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className={`truncate text-sm font-semibold ${
                          isVoided ? 'line-through text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        {m.thirdParty}
                      </span>
                      <span className="text-[11px] font-medium text-slate-400">
                        {m.folio}
                      </span>
                      {isVoided && <StatusBadge status={m.status} />}
                      <OriginBadge origin={m.origin} arqueoFolio={m.arqueoFolio} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {m.categoryName} · {m.note || 'Sin nota'}
                    </p>
                  </div>

                  <div className="hidden md:flex items-center gap-2 shrink-0">
                    <CasillaBadge
                      label={m.casillaNombre}
                      icon={m.casillaIcono}
                      color={m.casillaColor}
                    />
                  </div>

                  <div className="hidden sm:block text-right text-xs text-slate-400 shrink-0 w-28">
                    {formatShortDate(m.createdAt)}
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-bold tabular-nums sm:text-[15px] ${
                        isVoided
                          ? 'line-through text-slate-400'
                          : isIn
                          ? 'text-[#059669]'
                          : 'text-[#E11D48]'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {formatWithSymbol(m.amount, m.currencySymbol)}
                    </p>
                    <p className="text-[11px] text-slate-400 md:hidden">
                      {m.casillaNombre}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
