/** Redondeo financiero estricto a 2 decimales evitando errores de punto flotante y -0. */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON * Math.sign(value || 1)) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Redondeo para tasas de cambio (hasta 4 decimales). */
export function round4(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round((value + Number.EPSILON * Math.sign(value || 1)) * 10000) / 10000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** Suma exacta usando centavos enteros. */
export function addMoney(a: number, b: number): number {
  return (Math.round(round2(a) * 100) + Math.round(round2(b) * 100)) / 100;
}

/** Resta exacta usando centavos enteros. */
export function subMoney(a: number, b: number): number {
  return (Math.round(round2(a) * 100) - Math.round(round2(b) * 100)) / 100;
}

/** Multiplicación exacta (cantidad × valor unitario) redondeada a 2 decimales. */
export function mulMoney(qty: number, unit: number): number {
  return round2((qty * Math.round(unit * 100)) / 100);
}

/** Parsea texto numérico con coma o punto a número redondeado a 2 decimales. */
export function parseMoneyInput(raw: string): number {
  if (!raw || !raw.trim()) return 0;
  const normalized = raw.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return round2(parsed);
}

/** Formatea un monto con símbolo dinámico de moneda (ej. `$120,00`, `Bs. 5.400,00`, `€85,00`, `COP $420.000,00`). */
export function formatWithSymbol(
  amount: number,
  symbol: string = '$',
  showSign = false
): string {
  const safe = round2(amount);
  const abs = Math.abs(safe);
  const formattedNumber = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);

  const sign = safe < 0 ? '-' : showSign && safe > 0 ? '+' : '';
  const needsSpace = symbol.length > 1 && !symbol.endsWith(' ');
  return `${sign}${symbol}${needsSpace ? ' ' : ''}${formattedNumber}`;
}

export function formatCurrency(
  amount: number,
  currencyCode: string = 'USD',
  showSign = false,
  customSymbol?: string
): string {
  const sym =
    customSymbol ||
    (currencyCode === 'VES'
      ? 'Bs.'
      : currencyCode === 'EUR'
      ? '€'
      : currencyCode === 'COP'
      ? 'COP $'
      : '$');
  return formatWithSymbol(amount, sym, showSign);
}

export function formatExchangeRate(rate: number, maxDecimals = 2): string {
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDecimals,
  }).format(maxDecimals > 2 ? round4(rate) : round2(rate));
}

/** Convierte un monto en moneda nativa a su equivalente en USD según `tasaPorUsd`. */
export function toUsdByRate(amount: number, currencyCode: string, ratePerUsd: number): number {
  const safe = round2(amount);
  if (currencyCode.toUpperCase() === 'USD') return safe;
  if (!ratePerUsd || ratePerUsd <= 0) return 0;
  return round2(safe / ratePerUsd);
}

/** Compatibilidad directa para cálculos VES/USD. */
export function toUsdEquivalent(
  amount: number,
  currencyCode: string,
  ratePerUsd: number
): number {
  return toUsdByRate(amount, currencyCode, ratePerUsd);
}

/** Convierte un monto de una moneda origen a una destino usando tasas por 1 USD. */
export function suggestCrossRate(fromRatePerUsd: number, toRatePerUsd: number): number {
  if (!fromRatePerUsd || fromRatePerUsd <= 0 || !toRatePerUsd || toRatePerUsd <= 0) return 1;
  return round4(toRatePerUsd / fromRatePerUsd);
}

export function isSameLocalDay(isoDate: string, reference: Date = new Date()): boolean {
  const d = new Date(isoDate);
  return (
    d.getFullYear() === reference.getFullYear() &&
    d.getMonth() === reference.getMonth() &&
    d.getDate() === reference.getDate()
  );
}

export function getLocalDateInputValue(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDateTime(isoDate: string): string {
  const d = new Date(isoDate);
  const datePart = new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${datePart} · ${timePart}`;
}

export function formatShortDate(isoDate: string): string {
  const d = new Date(isoDate);
  const now = new Date();
  const time = new Intl.DateTimeFormat('es-VE', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);

  if (isSameLocalDay(isoDate, now)) {
    return `Hoy · ${time}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameLocalDay(isoDate, yesterday)) {
    return `Ayer · ${time}`;
  }

  const datePart = new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
  }).format(d);
  return `${datePart} · ${time}`;
}

export function formatDateOnly(isoDate: string): string {
  const d = new Date(isoDate);
  return new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDayLabel(isoDateKey: string): string {
  const [y, m, d] = isoDateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  return new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
  }).format(date);
}
