import { formatExchangeRate, round2, round4 } from './format';

export type RateOperation = 'same' | 'multiply' | 'divide';

export interface ExchangeRateRule {
  /** Moneda base de la tasa (siempre el lado izquierdo: "1 [baseCode] = ...") */
  baseCode: string;
  baseSymbol: string;
  /** Moneda cotizada (lado derecho: "... = X [quoteCode]") */
  quoteCode: string;
  quoteSymbol: string;
  /** Tasa sugerida por defecto (unidades de quoteCode por 1 baseCode) */
  defaultRate: number;
  /** Operación para convertir monto_origen -> monto_destino */
  operation: RateOperation;
  sameCurrency: boolean;
}

/**
 * Calcula la regla de tasa humana y legible entre dos monedas:
 * - Si son iguales: tasa 1:1.
 * - Si cualquiera es USD: USD es siempre la moneda base ("1 USD = X [otra]").
 * - Si ninguna es USD: la moneda más fuerte (menor tasaPorUsd) es la base,
 *   garantizando que la tasa cruzada sea siempre >= 1.
 */
export function resolveExchangeRateRule(params: {
  fromCode: string;
  fromSymbol: string;
  fromRatePerUsd: number;
  toCode: string;
  toSymbol: string;
  toRatePerUsd: number;
}): ExchangeRateRule {
  const fromCode = params.fromCode.toUpperCase();
  const toCode = params.toCode.toUpperCase();
  const fromRate = params.fromRatePerUsd > 0 ? params.fromRatePerUsd : 1;
  const toRate = params.toRatePerUsd > 0 ? params.toRatePerUsd : 1;

  if (fromCode === toCode) {
    return {
      baseCode: fromCode,
      baseSymbol: params.fromSymbol,
      quoteCode: toCode,
      quoteSymbol: params.toSymbol,
      defaultRate: 1,
      operation: 'same',
      sameCurrency: true,
    };
  }

  // Par que incluye USD: USD siempre es la base (1 USD = X [otra])
  if (fromCode === 'USD') {
    return {
      baseCode: 'USD',
      baseSymbol: params.fromSymbol,
      quoteCode: toCode,
      quoteSymbol: params.toSymbol,
      defaultRate: round4(toRate),
      operation: 'multiply',
      sameCurrency: false,
    };
  }

  if (toCode === 'USD') {
    return {
      baseCode: 'USD',
      baseSymbol: params.toSymbol,
      quoteCode: fromCode,
      quoteSymbol: params.fromSymbol,
      defaultRate: round4(fromRate),
      operation: 'divide',
      sameCurrency: false,
    };
  }

  // Par sin USD: la moneda más fuerte (menor tasa_por_usd) es la base
  if (fromRate <= toRate) {
    return {
      baseCode: fromCode,
      baseSymbol: params.fromSymbol,
      quoteCode: toCode,
      quoteSymbol: params.toSymbol,
      defaultRate: round4(toRate / fromRate),
      operation: 'multiply',
      sameCurrency: false,
    };
  }

  return {
    baseCode: toCode,
    baseSymbol: params.toSymbol,
    quoteCode: fromCode,
    quoteSymbol: params.fromSymbol,
    defaultRate: round4(fromRate / toRate),
    operation: 'divide',
    sameCurrency: false,
  };
}

/** Calcula `monto_destino` a partir de `monto_origen` y la tasa legible. */
export function computeDestinationAmount(
  fromAmount: number,
  rate: number,
  operation: RateOperation
): number {
  if (!Number.isFinite(fromAmount) || fromAmount <= 0) return 0;
  if (operation === 'same') return round2(fromAmount);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return operation === 'multiply'
    ? round2(fromAmount * rate)
    : round2(fromAmount / rate);
}

/**
 * Calcula `monto_origen` a partir de `monto_destino` y la tasa legible
 * (operación exactamente inversa a `computeDestinationAmount`).
 */
export function computeOriginAmount(
  destinationAmount: number,
  rate: number,
  rule: ExchangeRateRule
): number {
  if (!Number.isFinite(destinationAmount) || destinationAmount <= 0) return 0;
  if (rule.sameCurrency || rule.operation === 'same') return round2(destinationAmount);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return rule.operation === 'multiply'
    ? round2(destinationAmount / rate)
    : round2(destinationAmount * rate);
}

/** Recalcula la tasa efectiva legible cuando el usuario edita `monto_destino` manualmente. */
export function computeEffectiveRate(
  fromAmount: number,
  toAmount: number,
  operation: RateOperation
): number {
  if (operation === 'same') return 1;
  if (!Number.isFinite(fromAmount) || fromAmount <= 0 || !Number.isFinite(toAmount) || toAmount <= 0) {
    return 0;
  }
  return operation === 'multiply'
    ? round4(toAmount / fromAmount)
    : round4(fromAmount / toAmount);
}

/** Etiqueta explícita para historial, modales y Telegram (ej. "1 USD = 949,22 VES"). */
export function formatHumanRate(
  rate: number,
  baseCode: string,
  quoteCode: string
): string {
  if (baseCode.toUpperCase() === quoteCode.toUpperCase()) {
    return `1:1 (${baseCode.toUpperCase()})`;
  }
  const hasManyDecimals = Math.abs(rate - Math.round(rate * 100) / 100) >= 0.0001;
  return `1 ${baseCode.toUpperCase()} = ${formatExchangeRate(rate, hasManyDecimals ? 4 : 2)} ${quoteCode.toUpperCase()}`;
}
