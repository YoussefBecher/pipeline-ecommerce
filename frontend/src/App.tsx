import { useEffect, useMemo, useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Legend, Line, LineChart,
  ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { get, parametres } from "./api";
import { compact, dateCourte, decimal, moisCourt, moisLong, nombre, pourcent, reais } from "./format";
import { COULEURS, useTheme } from "./theme";
import Header from "./components/Header";
import FiltresBar from "./components/FiltresBar";
import KpiCard from "./components/KpiCard";
import Panneau from "./components/Panneau";
import type {
  CategorieCa, EtatCa, Filtres, Kpi, Metrique, NoteCount, NoteLivraison,
  OptionsFiltres, Paiement, Prediction,
} from "./types";

const FILTRES_VIDES: Filtres = { debut: "", fin: "", categorie: "", etat: "" };
const nom = (s: string) => s.replace(/_/g, " ");

interface Enrichi {
  paiements: Paiement[];
  notes: NoteCount[];
  livraison: NoteLivraison[];
  etats: EtatCa[];
}

export default function App() {
  const [theme, basculer] = useTheme();
  const c = COULEURS[theme];

  const [options, setOptions] = useState<OptionsFiltres | null>(null);
  const [filtres, setFiltres] = useState<Filtres>(FILTRES_VIDES);
  const [kpi, setKpi] = useState<Kpi | null>(null);
  const [categories, setCategories] = useState<CategorieCa[]>([]);
  const [enrichi, setEnrichi] = useState<Enrichi | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [chargement, setChargement] = useState(true);

  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [metriques, setMetriques] = useState<Metrique[]>([]);
  const [prevuDispo, setPrevuDispo] = useState(true);

  // Donnees independantes des filtres
  useEffect(() => {
    get<OptionsFiltres>("/api/filtres").then(setOptions).catch(() => undefined);
    Promise.all([get<Prediction[]>("/api/predictions"), get<Metrique[]>("/api/metriques")])
      .then(([p, m]) => { setPredictions(p); setMetriques(m); })
      .catch(() => setPrevuDispo(false));
  }, []);

  // Donnees filtrees : rechargees a chaque changement de filtre
  useEffect(() => {
    let annule = false;
    setChargement(true);
    const q = parametres(filtres);
    const qSansCat = parametres(filtres, true);
    Promise.all([
      get<Kpi>(`/api/kpi${q}`),
      get<CategorieCa[]>(`/api/top-categories${qSansCat}`),
    ])
      .then(([k, cats]) => {
        if (annule) return;
        setKpi(k); setCategories(cats); setErreur(null);
      })
      .catch((e: Error) => { if (!annule) setErreur(e.message); })
      .finally(() => { if (!annule) setChargement(false); });

    Promise.all([
      get<Paiement[]>(`/api/paiements${q}`),
      get<NoteCount[]>(`/api/notes${q}`),
      get<NoteLivraison[]>(`/api/note-livraison${q}`),
      get<EtatCa[]>(`/api/etats-vendeurs${q}`),
    ])
      .then(([paiements, notes, livraison, etats]) => {
        if (!annule) setEnrichi({ paiements, notes, livraison, etats });
      })
      .catch(() => { if (!annule) setEnrichi(null); });
    return () => { annule = true; };
  }, [filtres]);

  const actifs = [filtres.debut, filtres.fin, filtres.categorie, filtres.etat].filter(Boolean).length;
  const mensuel = kpi?.mensuel ?? [];

  const pic = useMemo(
    () => (mensuel.length ? mensuel.reduce((a, b) => (b.ca > a.ca ? b : a)) : null),
    [mensuel],
  );
  const blackFriday = mensuel.find((p) => p.mois === "2017-11-01");

  const infobulle = {
    contentStyle: { background: c.fondInfobulle, border: `1px solid ${c.grille}`, borderRadius: 8, fontSize: 12 },
    labelStyle: { color: c.texte },
  };
  const axe = { stroke: c.texte, fontSize: 11, tickLine: false, axisLine: { stroke: c.grille } };

  const futur = predictions.find((p) => p.type === "futur");
  const test = predictions.find((p) => p.type === "test");
  const retenu = metriques.find((m) => m.retenu);
  const base = metriques.find((m) => m.modele.startsWith("Baseline"));
  const gain = retenu && base ? (retenu.rmse / base.rmse - 1) * 100 : null;
  const gainMae = retenu && base ? (retenu.mae / base.mae - 1) * 100 : null;
  const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`;

  return (
    <div className="min-h-screen">
      <Header theme={theme} basculer={basculer} />

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 sm:space-y-6 sm:px-6 sm:py-6">
        <FiltresBar options={options} valeurs={filtres} changer={setFiltres}
          reinitialiser={() => setFiltres(FILTRES_VIDES)} actifs={actifs} />

        {erreur && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            Impossible de charger les données ({erreur}). Vérifie que l'API et l'entrepôt sont démarrés
            (<code>docker compose ps</code>), puis redémarre le frontend.
          </div>
        )}

        {/* KPI */}
        <section aria-label="Indicateurs clés" className={`grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5 ${chargement ? "opacity-60" : ""}`}>
          {kpi && (
            <>
              <KpiCard titre="Chiffre d'affaires" valeur={reais(kpi.ca)} cle="ca" mensuel={mensuel} couleur={c.principal} />
              <KpiCard titre="Commandes" valeur={nombre(kpi.commandes)} cle="commandes" mensuel={mensuel} couleur={c.principal} />
              <KpiCard titre="Panier moyen" valeur={reais(kpi.panier_moyen)} cle="panier_moyen" mensuel={mensuel} couleur={c.principal} />
              <KpiCard titre="Livraisons en retard" valeur={pourcent(kpi.taux_retard)} cle="taux_retard" mensuel={mensuel} couleur={c.accent} />
              <div className="col-span-2 xl:col-span-1">
                <KpiCard titre="Note moyenne" valeur={kpi.note_moyenne == null ? "—" : `${decimal(kpi.note_moyenne)} / 5`} cle="note" mensuel={mensuel} couleur={c.secondaire} />
              </div>
            </>
          )}
        </section>
        <p className="-mt-2 text-xs text-slate-500 dark:text-slate-400">
          Les tendances comparent le dernier mois de la période au mois précédent (▲ vert = amélioration, ▼ rouge = dégradation).
        </p>

        {/* CA mensuel */}
        <Panneau titre="Chiffre d'affaires mensuel" vide={mensuel.length === 0}
          sousTitre={pic ? `Pic : ${moisLong(pic.mois)} avec ${reais(pic.ca)}` : undefined}>
          <div className="h-64 sm:h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={mensuel} margin={{ top: 16, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={c.grille} vertical={false} />
                <XAxis dataKey="mois" tickFormatter={(v: string) => moisCourt(v)} {...axe} minTickGap={24} />
                <YAxis tickFormatter={(v: number) => compact(v)} {...axe} width={48} />
                <Tooltip {...infobulle} labelFormatter={(l) => moisLong(String(l))}
                  formatter={(v) => [reais(Number(v)), "CA"]} />
                {blackFriday && (
                  <ReferenceLine x="2017-11-01" stroke={c.accent} strokeDasharray="4 3"
                    label={{ value: "Black Friday", fill: c.accent, fontSize: 11, position: "insideTopLeft" }} />
                )}
                <Line type="monotone" dataKey="ca" stroke={c.principal} strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} />
                {pic && (
                  <ReferenceDot x={pic.mois} y={pic.ca} r={5} fill={c.principal} stroke="none"
                    label={{ value: compact(pic.ca), fill: c.texte, fontSize: 11, position: "top" }} />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Panneau>

        <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
          <Panneau titre="Top 10 catégories par chiffre d'affaires"
            sousTitre={filtres.categorie ? "Toutes catégories affichées pour comparaison (le filtre catégorie n'est pas appliqué ici)" : undefined}
            vide={categories.length === 0}>
            <div className="h-72 sm:h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={categories} layout="vertical" margin={{ top: 0, right: 64, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={c.grille} horizontal={false} />
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="categorie" tickFormatter={nom} {...axe} width={118} interval={0} />
                  <Tooltip {...infobulle} cursor={{ fill: c.grille, opacity: 0.4 }} formatter={(v) => [reais(Number(v)), "CA"]} labelFormatter={(l) => nom(String(l))} />
                  <Bar dataKey="ca" radius={[0, 4, 4, 0]} maxBarSize={22}>
                    {categories.map((k) => (
                      <Cell key={k.categorie} fill={k.categorie === filtres.categorie ? c.accent : c.principal} />
                    ))}
                    <LabelList dataKey="ca" position="right" formatter={(v: unknown) => compact(Number(v))} fill={c.texte} fontSize={11} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panneau>

          <Panneau titre="CA par État du vendeur (top 10)" vide={!enrichi || enrichi.etats.length === 0}
            message={enrichi ? undefined : "Données non chargées : relance l'ETL enrichi."}>
            <div className="h-72 sm:h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={enrichi?.etats ?? []} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={c.grille} vertical={false} />
                  <XAxis dataKey="etat" {...axe} />
                  <YAxis tickFormatter={(v: number) => compact(v)} {...axe} width={48} />
                  <Tooltip {...infobulle} cursor={{ fill: c.grille, opacity: 0.4 }} formatter={(v) => [reais(Number(v)), "CA"]} />
                  <Bar dataKey="ca" fill={c.secondaire} radius={[4, 4, 0, 0]}>
                    <LabelList dataKey="ca" position="top" formatter={(v: unknown) => compact(Number(v))} fill={c.texte} fontSize={10} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panneau>
        </div>

        <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
          <Panneau titre="Modes de paiement" sousTitre="Montant payé par type" vide={!enrichi || enrichi.paiements.length === 0}>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={enrichi?.paiements ?? []} layout="vertical" margin={{ top: 0, right: 64, bottom: 0, left: 0 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="payment_type" tickFormatter={nom} {...axe} width={90} />
                  <Tooltip {...infobulle} cursor={{ fill: c.grille, opacity: 0.4 }}
                    formatter={(v, n) => [n === "montant" ? reais(Number(v)) : nombre(Number(v)), n === "montant" ? "Montant" : "Commandes"]} />
                  <Bar dataKey="montant" fill={c.principal} radius={[0, 4, 4, 0]} maxBarSize={22}>
                    <LabelList dataKey="montant" position="right" formatter={(v: unknown) => compact(Number(v))} fill={c.texte} fontSize={11} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panneau>

          <Panneau titre="Répartition des notes" sousTitre="Nombre d'avis par note" vide={!enrichi || enrichi.notes.length === 0}>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={enrichi?.notes ?? []} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
                  <XAxis dataKey="note" tickFormatter={(v: number) => `${v} ★`} {...axe} />
                  <YAxis hide />
                  <Tooltip {...infobulle} cursor={{ fill: c.grille, opacity: 0.4 }} formatter={(v) => [nombre(Number(v)), "Avis"]} labelFormatter={(l) => `Note ${l} / 5`} />
                  <Bar dataKey="avis" radius={[4, 4, 0, 0]}>
                    {(enrichi?.notes ?? []).map((n) => (
                      <Cell key={n.note} fill={c.notes[Math.min(Math.max(n.note, 1), 5) - 1]} />
                    ))}
                    <LabelList dataKey="avis" position="top" formatter={(v: unknown) => compact(Number(v))} fill={c.texte} fontSize={11} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panneau>

          <Panneau titre="Note moyenne selon la livraison" sousTitre="Impact du retard sur la satisfaction"
            vide={!enrichi || enrichi.livraison.length === 0}>
            <div className="space-y-3">
              {(enrichi?.livraison ?? []).map((l) => {
                const retard = l.livraison === "En retard";
                return (
                  <div key={l.livraison} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-medium">{retard ? "Livrée en retard" : "Livrée à l'heure"}</span>
                      <span className="text-xl font-semibold" style={{ color: retard ? c.mauvaise : c.bonne }}>
                        {decimal(l.note)} <span className="text-xs font-normal text-slate-500">/ 5</span>
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full" style={{ width: `${(l.note / 5) * 100}%`, background: retard ? c.mauvaise : c.bonne }} />
                    </div>
                    <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{nombre(l.avis)} avis</div>
                  </div>
                );
              })}
            </div>
          </Panneau>
        </div>

        {/* Prévision */}
        <Panneau titre="Prévision des ventes hebdomadaires"
          sousTitre="Indépendante des filtres : modèle entraîné sur le CA global (86 semaines)"
          vide={!prevuDispo || predictions.length === 0}
          message="Prévisions non calculées : lance docker compose run --rm --no-deps ml-train">
          <div className="h-72 sm:h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={predictions} margin={{ top: 16, right: 32, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={c.grille} vertical={false} />
                <XAxis dataKey="semaine" tickFormatter={(v: string) => dateCourte(v)} {...axe} minTickGap={32} />
                <YAxis tickFormatter={(v: number) => compact(v)} {...axe} width={48} />
                <Tooltip {...infobulle} labelFormatter={(l) => `Semaine du ${dateCourte(String(l))}`}
                  formatter={(v, n) => [reais(Number(v)), String(n)]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {test && <ReferenceLine x={test.semaine} stroke={c.neutre} strokeDasharray="4 3"
                  label={{ value: "Début du test", fill: c.texte, fontSize: 11, position: "insideTopLeft" }} />}
                {futur && <ReferenceLine x={futur.semaine} stroke={c.accent} strokeDasharray="4 3"
                  label={{ value: "Prévision", fill: c.accent, fontSize: 11, position: "insideTopLeft" }} />}
                <Line name="Réel" dataKey="ca_reel" stroke={c.principal} strokeWidth={2} dot={false} connectNulls={false} />
                <Line name="Prédit (modèle)" dataKey="ca_predit" stroke={c.secondaire} strokeWidth={2} dot={false} strokeDasharray="5 3" />
                <Line name="Baseline (semaine précédente)" dataKey="ca_baseline" stroke={c.neutre} strokeWidth={1.5} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {retenu && (
            <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
              <strong>Modèle retenu : {retenu.modele}</strong> (RMSE la plus faible). Sur les 12 dernières semaines,
              l'erreur moyenne est de {reais(retenu.mae)} (RMSE {reais(retenu.rmse)})
              {gain != null && gainMae != null && (
                <> ; par rapport à la baseline (semaine précédente) : RMSE <strong>{pct(gain)}</strong>, MAE <strong>{pct(gainMae)}</strong>.{" "}
                  {gain < 0 && gainMae <= 0
                    ? "Le modèle est meilleur sur les deux mesures."
                    : gain < 0
                      ? "Le gain est faible et partiel (meilleur sur la RMSE, moins bon sur la MAE) : sur 12 semaines, le résultat reste peu concluant."
                      : "Le modèle ne fait pas mieux que la simple semaine précédente sur cette période."}</>
              )}
            </p>
          )}

          {metriques.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <tr><th className="py-2 pr-4">Modèle</th><th className="py-2 pr-4 text-right">MAE</th><th className="py-2 pr-4 text-right">RMSE</th><th className="py-2 text-right">Retenu</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {metriques.map((m) => (
                    <tr key={m.modele}>
                      <td className="py-2 pr-4 font-medium">{m.modele}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{reais(m.mae)}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{reais(m.rmse)}</td>
                      <td className="py-2 text-right">{m.retenu ? "✓" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panneau>

        <footer className="pb-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Données : jeu public Olist (Kaggle) · Pipeline Docker Compose : ETL · PostgreSQL · ML · FastAPI · React
        </footer>
      </main>
    </div>
  );
}
