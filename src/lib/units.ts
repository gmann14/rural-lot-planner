export type Units = "m" | "ft";
export const METRES_PER_FOOT = 0.3048;

export const toUnits = (metres: number, u: Units): number => (u === "ft" ? metres / METRES_PER_FOOT : metres);
export const fromUnits = (value: number, u: Units): number => (u === "ft" ? value * METRES_PER_FOOT : value);

export function formatLength(metres: number, u: Units, places = u === "ft" ? 1 : 2): string {
  return Number.isFinite(metres) ? `${toUnits(metres, u).toFixed(places)} ${u}` : "no reading";
}

/** Rounds down, so a distance that falls short never prints as if it met the minimum. */
export function formatMeasured(metres: number, u: Units): string {
  if (!Number.isFinite(metres)) return "no reading";
  const k = u === "ft" ? 10 : 100;
  return `${(Math.floor(toUnits(metres, u) * k + 1e-6) / k).toFixed(u === "ft" ? 1 : 2)} ${u}`;
}

/** Minimums print as the document gives them, followed by the units in use if those differ. */
export function formatMinimum(min: { readonly minDistance: number; readonly unit: Units }, u: Units): string {
  const given = `${Number(min.minDistance.toFixed(3))} ${min.unit}`;
  return u === min.unit ? given : `${given} (${toUnits(fromUnits(min.minDistance, min.unit), u).toFixed(u === "ft" ? 1 : 2)} ${u})`;
}

/** Rounds up, so an error never prints as smaller than it is. */
export function formatError(metres: number | null, u: Units): string {
  if (metres === null || !Number.isFinite(metres)) return "unknown";
  const k = u === "ft" || metres >= 1 ? 10 : 100;
  return `${Number((Math.ceil(toUnits(metres, u) * k - 1e-6) / k).toFixed(2))} ${u}`;
}

/** Whole numbers with commas. The page is in English, so this does not follow the reader's own country. */
export const formatWhole = (n: number): string => Math.round(n).toLocaleString("en");

export function formatArea(m2: number, u: Units): string {
  if (!Number.isFinite(m2)) return "no reading";
  const whole = formatWhole;
  return u === "ft"
    ? `${whole(m2 / METRES_PER_FOOT ** 2)} sq ft (${(m2 / 4046.8564224).toFixed(2)} acres)`
    : `${whole(m2)} m² (${(m2 / 10000).toFixed(2)} ha)`;
}

export const formatSmallArea = (m2: number, u: Units): string => (u === "ft" ? `${Math.round(m2 / METRES_PER_FOOT ** 2)} sq ft` : `${Math.round(m2)} m²`);
