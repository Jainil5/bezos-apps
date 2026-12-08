/** Quantities are stored as integer thousandths to avoid floating point drift. */

const MAX_DECIMALS = 3;

export function parseQuantityToMilli(input: string | number): number {
  const raw = String(input).trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`Invalid quantity: ${input}`);
  }
  const [whole, fraction = ""] = raw.split(".");
  if (fraction.length > MAX_DECIMALS) {
    throw new Error(`Quantity ${input} has more than ${MAX_DECIMALS} decimals`);
  }
  const padded = (fraction + "0".repeat(MAX_DECIMALS)).slice(0, MAX_DECIMALS);
  return Number(whole) * 1000 + Number(padded);
}

export function formatQuantity(quantityMilli: number): string {
  const whole = Math.floor(quantityMilli / 1000);
  const fraction = String(quantityMilli % 1000).padStart(3, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}
