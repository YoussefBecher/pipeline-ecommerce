const TIRET = "—";

export const nombre = (n: number | null | undefined): string =>
  n == null ? TIRET : Math.round(n).toLocaleString("fr-FR");

export const reais = (n: number | null | undefined): string =>
  n == null ? TIRET : `${Math.round(n).toLocaleString("fr-FR")} R$`;

/** 1 250 000 -> "1,25 M", 48 300 -> "48 k" : pour les axes. */
export function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 999500) return `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}\u00a0M`;
  if (a >= 1e3) return `${(n / 1e3).toLocaleString("fr-FR", { maximumFractionDigits: 0 })}\u00a0k`;
  return Math.round(n).toLocaleString("fr-FR");
}

export const pourcent = (x: number | null | undefined, d = 1): string =>
  x == null ? TIRET : `${(x * 100).toLocaleString("fr-FR", { maximumFractionDigits: d })} %`;

export const decimal = (x: number | null | undefined, d = 2): string =>
  x == null ? TIRET : x.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });

const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** "2018-03-01" -> "mars 2018" (sans fuseau horaire : on decoupe la chaine). */
export function moisLong(iso: string): string {
  const [a, m] = iso.split("-");
  return `${MOIS[Number(m) - 1]} ${a}`;
}

/** "2018-03-01" -> "mars 18" (axes). */
export function moisCourt(iso: string): string {
  const [a, m] = iso.split("-");
  return `${MOIS[Number(m) - 1]} ${a.slice(2)}`;
}

export function dateCourte(iso: string): string {
  const [a, m, j] = iso.split("-");
  return `${j}/${m}/${a.slice(2)}`;
}
