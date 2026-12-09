/**
 * Money is stored as integer minor units (cents, paise, ...) plus a currency
 * code. Nothing in the suite performs floating-point arithmetic on money.
 */

export type CurrencyCode = string;

/** Integer division with half-up rounding. Both arguments must be non-negative. */
export function roundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isInteger(numerator) || !Number.isInteger(denominator)) {
    throw new Error("roundHalfUp requires integers");
  }
  if (denominator <= 0) throw new Error("denominator must be positive");
  if (numerator < 0) throw new Error("roundHalfUp requires a non-negative numerator");
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/** quantity is stored in thousandths, so 1.5 units is 1500. */
export function multiplyByQuantity(
  unitPriceMinor: number,
  quantityMilli: number,
): number {
  return roundHalfUp(unitPriceMinor * quantityMilli, 1000);
}

/** Applies a rate expressed in basis points (100 bps = 1%). */
export function applyBps(amountMinor: number, bps: number): number {
  if (bps === 0) return 0;
  return roundHalfUp(amountMinor * bps, 10_000);
}

export function minorUnitDigits(currency: CurrencyCode): number {
  try {
    const options = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).resolvedOptions();
    return options.maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

/**
 * Parses a user-entered decimal amount (for example "12.50") into minor units.
 * Rejects anything that is not a plain non-negative decimal with at most the
 * currency's minor-unit precision.
 */
export function parseMoneyToMinor(
  input: string | number,
  currency: CurrencyCode = "USD",
): number {
  const raw = String(input).trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid amount: ${input}`);
  }
  const digits = minorUnitDigits(currency);
  const [whole, fraction = ""] = raw.split(".");
  if (fraction.length > digits) {
    throw new Error(
      `Amount ${input} has more than ${digits} decimal places for ${currency}`,
    );
  }
  const padded = (fraction + "0".repeat(digits)).slice(0, digits);
  const scale = Math.pow(10, digits);
  return Number(whole) * scale + Number(padded || "0");
}

export function minorToMajorString(
  amountMinor: number,
  currency: CurrencyCode = "USD",
): string {
  const digits = minorUnitDigits(currency);
  const negative = amountMinor < 0;
  const absolute = Math.abs(amountMinor);
  const scale = Math.pow(10, digits);
  const whole = Math.floor(absolute / scale);
  const fraction = String(absolute % scale).padStart(digits, "0");
  const value = digits > 0 ? `${whole}.${fraction}` : String(whole);
  return negative ? `-${value}` : value;
}

export function formatMoney(
  amountMinor: number,
  currency: CurrencyCode = "USD",
  locale = "en-US",
): string {
  const digits = minorUnitDigits(currency);
  const major = amountMinor / Math.pow(10, digits);
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(digits)}`;
  }
}
