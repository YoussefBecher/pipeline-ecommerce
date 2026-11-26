import type { CleKpi } from "../kpi";
import { estFavorable, libelleTendance, serie, tendance } from "../kpi";
import { moisLong } from "../format";
import type { PointMensuel } from "../types";

function Sparkline({ valeurs, couleur }: { valeurs: number[]; couleur: string }) {
  if (valeurs.length < 2) return null;
  const w = 100, h = 28;
  const min = Math.min(...valeurs), max = Math.max(...valeurs);
  const ecart = max - min || 1;
  const pts = valeurs.map((v, i) => `${(i / (valeurs.length - 1)) * w},${h - 2 - ((v - min) / ecart) * (h - 4)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="h-7 w-full" aria-hidden="true">
      <polyline points={pts} fill="none" stroke={couleur} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

interface Props {
  titre: string;
  valeur: string;
  cle: CleKpi;
  mensuel: PointMensuel[];
  couleur: string;
}

export default function KpiCard({ titre, valeur, cle, mensuel, couleur }: Props) {
  const t = tendance(mensuel, cle);
  const fav = t ? estFavorable(cle, t.delta) : null;
  const teinte =
    fav === null
      ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
      : fav
        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
        : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300";
  const fleche = !t || t.delta === 0 ? "→" : t.delta > 0 ? "▲" : "▼";

  return (
    <div className="carte flex flex-col gap-2 p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{titre}</div>
      <div className="text-2xl font-semibold tracking-tight sm:text-[1.65rem]">{valeur}</div>
      <div className="flex items-center gap-2 text-xs">
        {t ? (
          <>
            <span className={`rounded-md px-1.5 py-0.5 font-semibold ${teinte}`}>
              {fleche} {libelleTendance(t)}
            </span>
            <span className="truncate text-slate-500 dark:text-slate-400">vs {moisLong(t.moisPrecedent)}</span>
          </>
        ) : (
          <span className="text-slate-400 dark:text-slate-500">Tendance indisponible</span>
        )}
      </div>
      <Sparkline valeurs={serie(mensuel, cle).map((p) => p.v)} couleur={couleur} />
    </div>
  );
}
