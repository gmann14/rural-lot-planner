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

/** Minimums print as the document gives them, in metres, with feet added when feet are in use. */
export function formatMinimum(metres: number, u: Units): string {
  const m = `${Number(metres.toFixed(3))} m`;
  return u === "ft" ? `${m} (${toUnits(metres, u).toFixed(1)} ft)` : m;
}

export function formatArea(m2: number, u: Units): string {
  if (!Number.isFinite(m2)) return "no reading";
  const whole = (n: number): string => Math.round(n).toLocaleString("en-CA");
  return u === "ft"
    ? `${whole(m2 / METRES_PER_FOOT ** 2)} sq ft (${(m2 / 4046.8564224).toFixed(2)} acres)`
    : `${whole(m2)} m² (${(m2 / 10000).toFixed(2)} ha)`;
}

export const formatSmallArea = (m2: number, u: Units): string => (u === "ft" ? `${Math.round(m2 / METRES_PER_FOOT ** 2)} sq ft` : `${Math.round(m2)} m²`);
