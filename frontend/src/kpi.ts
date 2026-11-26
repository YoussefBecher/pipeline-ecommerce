import type { PointMensuel } from "./types";

export type CleKpi = "ca" | "commandes" | "panier_moyen" | "taux_retard" | "note";

export interface Tendance {
  /** Variation : en % pour ca/commandes/panier, en points pour le taux de retard, absolue pour la note. */
  delta: number;
  unite: "%" | "pts" | "";
  moisCourant: string;
  moisPrecedent: string;
}

/** Pour ces indicateurs, une baisse est une bonne nouvelle. */
export const BAISSE_FAVORABLE: Record<CleKpi, boolean> = {
  ca: false,
  commandes: false,
  panier_moyen: false,
  taux_retard: true,
  note: false,
};

function moisSuivant(iso: string): string {
  const [a, m] = iso.split("-").map(Number);
  const suivant = m === 12 ? [a + 1, 1] : [a, m + 1];
  return `${suivant[0]}-${String(suivant[1]).padStart(2, "0")}-01`;
}

/**
 * Evolution du dernier mois par rapport au mois precedent.
 * Retourne null s'il n'y a pas deux mois consecutifs avec une valeur exploitable.
 */
export function tendance(mensuel: PointMensuel[], cle: CleKpi): Tendance | null {
  if (mensuel.length < 2) return null;
  const prec = mensuel[mensuel.length - 2];
  const cour = mensuel[mensuel.length - 1];
  if (moisSuivant(prec.mois) !== cour.mois) return null;
  const a = prec[cle];
  const b = cour[cle];
  if (a == null || b == null) return null;

  const base = { moisCourant: cour.mois, moisPrecedent: prec.mois };
  if (cle === "taux_retard") return { ...base, delta: (b - a) * 100, unite: "pts" };
  if (cle === "note") return { ...base, delta: b - a, unite: "" };
  if (a === 0) return null;
  return { ...base, delta: ((b - a) / a) * 100, unite: "%" };
}

/** true = evolution favorable, false = defavorable, null = stable (|delta| < 0,05). */
export function estFavorable(cle: CleKpi, delta: number): boolean | null {
  const seuil = cle === "note" ? 0.005 : 0.05;
  if (Math.abs(delta) < seuil) return null;
  return BAISSE_FAVORABLE[cle] ? delta < 0 : delta > 0;
}

export function libelleTendance(t: Tendance): string {
  const d = t.unite === "" ? 2 : 1; // la note se lit au centieme
  const arrondi = Number(t.delta.toFixed(d));
  const signe = arrondi > 0 ? "+" : arrondi < 0 ? "−" : "";
  const valeur = Math.abs(t.delta).toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const unite = t.unite === "%" ? " %" : t.unite === "pts" ? " pt" : "";
  return `${signe}${valeur}${unite}`;
}

/** Deux nombres en "tendance" doivent etre rendus du plus ancien au plus recent. */
export function serie(mensuel: PointMensuel[], cle: CleKpi): { mois: string; v: number }[] {
  return mensuel.filter((p) => p[cle] != null).map((p) => ({ mois: p.mois, v: p[cle] as number }));
}
