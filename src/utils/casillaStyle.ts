import {
  Banknote,
  Coins,
  CreditCard,
  Landmark,
  Vault,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { CasillaColorKey, CasillaIconKey } from '../types/cash';

export const CASILLA_ICON_MAP: Record<CasillaIconKey, LucideIcon> = {
  Banknote,
  Coins,
  Vault,
  Landmark,
  CreditCard,
  Wallet,
};

export const CASILLA_ICON_LABELS: Record<CasillaIconKey, string> = {
  Banknote: 'Billetes',
  Coins: 'Monedas',
  Vault: 'Bóveda',
  Landmark: 'Banco',
  CreditCard: 'Tarjeta',
  Wallet: 'Cartera',
};

export function getCasillaIcon(icon?: CasillaIconKey): LucideIcon {
  return (icon && CASILLA_ICON_MAP[icon]) || Wallet;
}

export interface CasillaColorStyle {
  label: string;
  /** Icon container background + icon color */
  iconBg: string;
  /** Badge pill style */
  badge: string;
  /** Swatch preview dot in Configuración */
  dot: string;
  /** Border accent when selected */
  selectedRing: string;
}

export const CASILLA_COLOR_STYLES: Record<CasillaColorKey, CasillaColorStyle> = {
  emerald: {
    label: 'Esmeralda',
    iconBg: 'bg-emerald-50 text-emerald-600',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    dot: 'bg-emerald-500',
    selectedRing: 'border-emerald-500 bg-emerald-50/70 text-emerald-800 ring-2 ring-emerald-500/20',
  },
  blue: {
    label: 'Azul',
    iconBg: 'bg-sky-50 text-sky-600',
    badge: 'bg-sky-50 text-sky-700 border-sky-200/70',
    dot: 'bg-sky-500',
    selectedRing: 'border-sky-500 bg-sky-50/70 text-sky-800 ring-2 ring-sky-500/20',
  },
  purple: {
    label: 'Púrpura',
    iconBg: 'bg-violet-50 text-violet-600',
    badge: 'bg-violet-50 text-violet-700 border-violet-200/70',
    dot: 'bg-violet-500',
    selectedRing: 'border-violet-500 bg-violet-50/70 text-violet-800 ring-2 ring-violet-500/20',
  },
  amber: {
    label: 'Ámbar',
    iconBg: 'bg-amber-50 text-amber-600',
    badge: 'bg-amber-50 text-amber-700 border-amber-200/70',
    dot: 'bg-amber-500',
    selectedRing: 'border-amber-500 bg-amber-50/70 text-amber-800 ring-2 ring-amber-500/20',
  },
  rose: {
    label: 'Rosa',
    iconBg: 'bg-rose-50 text-rose-600',
    badge: 'bg-rose-50 text-rose-700 border-rose-200/70',
    dot: 'bg-rose-500',
    selectedRing: 'border-rose-500 bg-rose-50/70 text-rose-800 ring-2 ring-rose-500/20',
  },
  slate: {
    label: 'Gris',
    iconBg: 'bg-slate-100 text-slate-600',
    badge: 'bg-slate-100 text-slate-700 border-slate-200/80',
    dot: 'bg-slate-500',
    selectedRing: 'border-slate-500 bg-slate-100 text-slate-900 ring-2 ring-slate-400/20',
  },
};

export function getCasillaColorStyle(color?: CasillaColorKey): CasillaColorStyle {
  return (color && CASILLA_COLOR_STYLES[color]) || CASILLA_COLOR_STYLES.emerald;
}
