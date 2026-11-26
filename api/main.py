"""API de l'entrepot de donnees e-commerce (Olist) - lit le DWH PostgreSQL."""
import math
import os
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from fastapi import Depends, FastAPI, HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.exc import ProgrammingError

import requetes as q

engine = create_engine(os.environ["DB_URL"], pool_pre_ping=True)
app = FastAPI(title="API decisionnelle e-commerce (Olist)")

MESSAGE_ETL = "Tables enrichies absentes (relancer l'ETL)"


def nettoyer(valeur):
    """Rend une valeur SQL serialisable en JSON (dates, Decimal, NaN)."""
    if isinstance(valeur, (date, datetime)):
        return valeur.isoformat()[:10]
    if isinstance(valeur, Decimal):
        return float(valeur)
    if isinstance(valeur, float) and math.isnan(valeur):
        return None
    return valeur


def lignes(sql: str, params: Optional[dict] = None):
    with engine.connect() as conn:
        resultat = conn.execute(text(sql), params or {}).mappings()
        return [{k: nettoyer(v) for k, v in ligne.items()} for ligne in resultat]


def lignes_ou_404(sql: str, params: dict, message: str):
    try:
        return lignes(sql, params)
    except ProgrammingError:
        raise HTTPException(status_code=404, detail=message)


class Filtres:
    """Filtres communs, lus dans les parametres de requete (?debut=...&etat=...)."""

    def __init__(self, debut: Optional[date] = None, fin: Optional[date] = None,
                 categorie: Optional[str] = None, etat: Optional[str] = None):
        self.debut = debut
        self.fin = fin
        self.categorie = categorie or None
        self.etat = etat or None

    def where(self, sans_categorie: bool = False):
        return q.filtre(self.debut, self.fin, self.categorie, self.etat, sans_categorie)


@app.get("/api/health")
def health():
    return {"statut": "ok"}


@app.get("/api/filtres")
def filtres_disponibles():
    return {
        "categories": [r["categorie"] for r in lignes(q.SQL_CATEGORIES)],
        "etats": [r["customer_state"] for r in lignes(q.SQL_ETATS)],
        "debut": q.DEBUT_DEFAUT.isoformat(),
        "fin": q.FIN_DEFAUT.isoformat(),
    }


@app.get("/api/kpi")
def kpi(f: Filtres = Depends()):
    where, params = f.where()
    totaux = lignes(q.sql_totaux(where), params)[0]
    mensuel = lignes(q.sql_mensuel(where), params)

    notes_par_mois = {}
    note_moyenne = None
    try:
        notes_par_mois = {r["mois"]: r["note"] for r in lignes(q.sql_notes_mensuelles(where), params)}
        note_moyenne = lignes(q.sql_note_totale(where), params)[0]["note"]
    except ProgrammingError:
        pass  # tables d'avis pas encore chargees

    for ligne in mensuel:
        ligne["panier_moyen"] = ligne["ca"] / ligne["commandes"] if ligne["commandes"] else None
        ligne["note"] = notes_par_mois.get(ligne["mois"])

    ca = totaux["ca"] or 0.0
    commandes = totaux["commandes"] or 0
    return {
        "ca": ca,
        "commandes": commandes,
        "panier_moyen": ca / commandes if commandes else 0.0,
        "taux_retard": totaux["taux_retard"],
        "delai_moyen": totaux["delai_moyen"],
        "note_moyenne": note_moyenne,
        "mensuel": mensuel,
    }


@app.get("/api/ventes-mensuelles")
def ventes_mensuelles(f: Filtres = Depends()):
    where, params = f.where()
    return lignes(q.sql_mensuel(where), params)


@app.get("/api/top-categories")
def top_categories(f: Filtres = Depends()):
    where, params = f.where(sans_categorie=True)
    return lignes(q.sql_top_categories(where), params)


@app.get("/api/paiements")
def paiements(f: Filtres = Depends()):
    where, params = f.where()
    return lignes_ou_404(q.sql_paiements(where), params, MESSAGE_ETL)


@app.get("/api/notes")
def notes(f: Filtres = Depends()):
    where, params = f.where()
    return lignes_ou_404(q.sql_notes(where), params, MESSAGE_ETL)


@app.get("/api/note-livraison")
def note_livraison(f: Filtres = Depends()):
    where, params = f.where()
    return lignes_ou_404(q.sql_note_livraison(where), params, MESSAGE_ETL)


@app.get("/api/etats-vendeurs")
def etats_vendeurs(f: Filtres = Depends()):
    where, params = f.where()
    return lignes_ou_404(q.sql_etats_vendeurs(where), params, MESSAGE_ETL)


@app.get("/api/predictions")
def predictions():
    try:
        return lignes("SELECT * FROM fact_predictions ORDER BY semaine")
    except ProgrammingError:
        raise HTTPException(status_code=404, detail="Predictions non calculees (lancer ml-train)")


@app.get("/api/metriques")
def metriques():
    try:
        return lignes("SELECT * FROM model_metrics")
    except ProgrammingError:
        raise HTTPException(status_code=404, detail="Metriques non calculees (lancer ml-train)")
