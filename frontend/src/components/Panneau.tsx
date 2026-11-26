import type { ReactNode } from "react";

interface Props {
  titre: string;
  sousTitre?: string;
  children: ReactNode;
  vide?: boolean;
  message?: string;
}

/** Cadre commun des graphiques : titre, lecture a retenir, et etat vide. */
export default function Panneau({ titre, sousTitre, children, vide, message }: Props) {
  return (
    <section className="carte min-w-0 p-4 sm:p-5">
      <h2 className="text-sm font-semibold">{titre}</h2>
      {sousTitre && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{sousTitre}</p>}
      <div className="mt-4">
        {vide ? (
          <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-300 px-4 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            {message ?? "Aucune donnée pour ces filtres."}
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}
