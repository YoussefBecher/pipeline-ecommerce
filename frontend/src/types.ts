export interface PointMensuel {
  mois: string; // "2018-03-01"
  ca: number;
  commandes: number;
  panier_moyen: number | null;
  taux_retard: number | null; // 0..1
  note: number | null;
}

export interface Kpi {
  ca: number;
  commandes: number;
  panier_moyen: number;
  taux_retard: number | null;
  delai_moyen: number | null;
  note_moyenne: number | null;
  mensuel: PointMensuel[];
}

export interface OptionsFiltres {
  categories: string[];
  etats: string[];
  debut: string;
  fin: string;
}

export interface Filtres {
  debut: string;
  fin: string;
  categorie: string;
  etat: string;
}

export interface CategorieCa { categorie: string; ca: number }
export interface Paiement { payment_type: string; commandes: number; montant: number }
export interface NoteCount { note: number; avis: number }
export interface NoteLivraison { livraison: string; note: number; avis: number }
export interface EtatCa { etat: string; ca: number }

export interface Prediction {
  semaine: string;
  ca_reel: number | null;
  ca_predit: number | null;
  ca_baseline: number | null;
  type: "historique" | "test" | "futur";
  modele: string;
}

export interface Metrique { modele: string; mae: number; rmse: number; retenu: boolean }
