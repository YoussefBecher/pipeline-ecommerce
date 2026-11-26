import type { Filtres } from "./types";

export async function get<T>(chemin: string): Promise<T> {
  const reponse = await fetch(chemin);
  if (!reponse.ok) {
    throw new Error(`${chemin} : erreur ${reponse.status}`);
  }
  return (await reponse.json()) as T;
}

/** Construit "?debut=...&etat=..." ; les filtres vides sont ignores. */
export function parametres(f: Filtres, sansCategorie = false): string {
  const p = new URLSearchParams();
  if (f.debut) p.set("debut", f.debut);
  if (f.fin) p.set("fin", f.fin);
  if (f.categorie && !sansCategorie) p.set("categorie", f.categorie);
  if (f.etat) p.set("etat", f.etat);
  const s = p.toString();
  return s ? `?${s}` : "";
}
