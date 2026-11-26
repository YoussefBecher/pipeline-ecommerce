import type { ReactNode } from "react";

import type { Filtres, OptionsFiltres } from "../types";

interface Props {
  options: OptionsFiltres | null;
  valeurs: Filtres;
  changer: (f: Filtres) => void;
  reinitialiser: () => void;
  actifs: number;
}

function Champ({ libelle, children }: { libelle: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400">{libelle}</span>
      {children}
    </label>
  );
}

export default function FiltresBar({ options, valeurs, changer, reinitialiser, actifs }: Props) {
  const maj = (cle: keyof Filtres, v: string) => changer({ ...valeurs, [cle]: v });
  return (
    <section aria-label="Filtres" className="carte p-3 sm:p-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Champ libelle="Du">
          <input type="date" className="champ" value={valeurs.debut} min={options?.debut} max={valeurs.fin || options?.fin}
            onChange={(e) => maj("debut", e.target.value)} />
        </Champ>
        <Champ libelle="Au">
          <input type="date" className="champ" value={valeurs.fin} min={valeurs.debut || options?.debut} max={options?.fin}
            onChange={(e) => maj("fin", e.target.value)} />
        </Champ>
        <Champ libelle="Catégorie">
          <select className="champ" value={valeurs.categorie} onChange={(e) => maj("categorie", e.target.value)}>
            <option value="">Toutes</option>
            {options?.categories.map((c) => (
              <option key={c} value={c}>{c.replace(/_/g, " ")}</option>
            ))}
          </select>
        </Champ>
        <Champ libelle="État du client">
          <select className="champ" value={valeurs.etat} onChange={(e) => maj("etat", e.target.value)}>
            <option value="">Tous</option>
            {options?.etats.map((e) => (
              <option key={e} value={e}>{e}</option>
            ))}
          </select>
        </Champ>
        <div className="col-span-2 flex items-end lg:col-span-1">
          <button type="button" onClick={reinitialiser} disabled={actifs === 0}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-marque-500/40 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            Réinitialiser{actifs > 0 ? ` (${actifs})` : ""}
          </button>
        </div>
      </div>
    </section>
  );
}
