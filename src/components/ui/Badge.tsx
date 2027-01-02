import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  Scale,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  ArqueoDifferenceStatus,
  CasillaColorKey,
  CasillaIconKey,
  MovementOrigin,
  MovementStatus,
  MovementType,
} from '../../types/cash';
import { getCasillaColorStyle, getCasillaIcon } from '../../utils/casillaStyle';

export function CasillaBadge({
  label,
  icon,
  color,
}: {
  label: string;
  icon?: CasillaIconKey;
  color?: CasillaColorKey;
}) {
  const style = getCasillaColorStyle(color);
  const Icon = getCasillaIcon(icon);

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${style.badge}`}
    >
      <Icon className="h-3.5 w-3.5 opacity-80" />
      {label}
    </span>
  );
}

/** Alias de compatibilidad para vistas */
export const MethodBadge = CasillaBadge;

export function TypeBadge({ type }: { type: MovementType }) {
  const isIn = type === 'ENTRADA';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
        isIn ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#FFF1F2] text-[#E11D48]'
      }`}
    >
      {isIn ? (
        <ArrowDownLeft className="h-3.5 w-3.5" />
      ) : (
        <ArrowUpRight className="h-3.5 w-3.5" />
      )}
      {isIn ? 'Entrada' : 'Salida'}
    </span>
  );
}

export function StatusBadge({ status }: { status: MovementStatus }) {
  if (status === 'ACTIVO') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 whitespace-nowrap">
        <span className="h-1.5 w-1.5 rounded-full bg-[#00B19D]" />
        Activo
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-500 whitespace-nowrap">
      <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
      Anulado
    </span>
  );
}

export function OriginBadge({
  origin,
  arqueoFolio,
}: {
  origin: MovementOrigin;
  arqueoFolio?: string;
}) {
  if (origin === 'TRASLADO') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-sky-700 whitespace-nowrap">
        <ArrowLeftRight className="h-3 w-3" />
        Traslado
      </span>
    );
  }
  if (origin !== 'AJUSTE_ARQUEO') return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700 whitespace-nowrap"
      title={arqueoFolio ? `Generado automáticamente por ${arqueoFolio}` : 'Ajuste automático de arqueo'}
    >
      <Scale className="h-3 w-3" />
      Ajuste{arqueoFolio ? ` · ${arqueoFolio}` : ''}
    </span>
  );
}

export function ArqueoStatusBadge({ status }: { status: ArqueoDifferenceStatus }) {
  if (status === 'CUADRADO') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#059669] whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Cuadrado
      </span>
    );
  }
  if (status === 'SOBRANTE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#059669] whitespace-nowrap">
        <TrendingUp className="h-3.5 w-3.5" />
        Sobrante
      </span>
    );
  }
  if (status === 'MIXTO') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5" />
        Descuadres (Mixto)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-[#FFF1F2] px-2.5 py-0.5 text-xs font-semibold text-[#E11D48] whitespace-nowrap">
      <TrendingDown className="h-3.5 w-3.5" />
      Faltante
    </span>
  );
}
