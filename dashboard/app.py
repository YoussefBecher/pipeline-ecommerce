import os

import pandas as pd
import streamlit as st
from sqlalchemy import create_engine

st.set_page_config(page_title="E-commerce Olist - Tableau de bord", layout="wide")

engine = create_engine(os.environ["DB_URL"])


@st.cache_data(ttl=300)
def requete(sql):
    return pd.read_sql(sql, engine)


st.title("Tableau de bord e-commerce (Olist)")
st.caption("Source : entrepôt de données PostgreSQL alimenté par le pipeline ETL conteneurisé")

# --- KPI -------------------------------------------------------------------
kpi = requete("""
    SELECT SUM(price) AS ca,
           COUNT(DISTINCT order_id) AS commandes,
           AVG(en_retard::int)::float AS taux_retard,
           AVG(delai_livraison_j)::float AS delai
    FROM fact_commandes
""").iloc[0]

c1, c2, c3, c4 = st.columns(4)
c1.metric("Chiffre d'affaires", f"{kpi['ca']:,.0f} R$".replace(",", " "))
c2.metric("Commandes", f"{int(kpi['commandes']):,}".replace(",", " "))
c3.metric("Panier moyen", f"{kpi['ca'] / kpi['commandes']:,.0f} R$".replace(",", " "))
c4.metric("Livraisons en retard", f"{kpi['taux_retard'] * 100:.1f} %")

# --- CA mensuel et catégories ------------------------------------------------
gauche, droite = st.columns(2)

with gauche:
    st.subheader("Chiffre d'affaires mensuel")
    mensuel = requete("""
        SELECT date_trunc('month', date_commande::date)::date AS mois,
               SUM(price) AS ca
        FROM fact_commandes
        GROUP BY 1 ORDER BY 1
    """)
    mensuel = mensuel[(mensuel["mois"] >= pd.Timestamp("2017-01-01").date())
                      & (mensuel["mois"] <= pd.Timestamp("2018-08-01").date())]
    st.line_chart(mensuel.set_index("mois")["ca"])

with droite:
    st.subheader("Top 10 catégories par chiffre d'affaires")
    cats = requete("""
        SELECT p.categorie, SUM(f.price) AS ca
        FROM fact_commandes f
        JOIN dim_produit p ON p.product_id = f.product_id
        GROUP BY 1 ORDER BY 2 DESC LIMIT 10
    """)
    st.bar_chart(cats.set_index("categorie")["ca"], horizontal=True)

# --- Prévision ---------------------------------------------------------------
st.header("Prévision des ventes hebdomadaires")
try:
    pred = requete("SELECT * FROM fact_predictions ORDER BY semaine")
    metriques = requete("SELECT * FROM model_metrics")
except Exception:
    st.warning("Les prévisions ne sont pas encore calculées. "
               "Lance : docker compose run --rm --no-deps ml-train")
    st.stop()

pred["semaine"] = pd.to_datetime(pred["semaine"])
courbes = pred.set_index("semaine")[["ca_reel", "ca_predit", "ca_baseline"]]
courbes.columns = ["Réel", "Prédit (modèle)", "Baseline (semaine précédente)"]
st.line_chart(courbes)

retenu = metriques[metriques["retenu"]].iloc[0]
base = metriques[metriques["modele"].str.startswith("Baseline")].iloc[0]
var_mae = (retenu["mae"] / base["mae"] - 1) * 100
var_rmse = (retenu["rmse"] / base["rmse"] - 1) * 100
st.markdown(f"**Modèle retenu : {retenu['modele']}** (choisi sur la RMSE). Sur les 12 dernières "
            f"semaines, l'erreur moyenne (MAE) est de {retenu['mae']:,.0f} R$ "
            f"({var_mae:+.1f} % par rapport à la baseline) et la RMSE de {retenu['rmse']:,.0f} R$ "
            f"({var_rmse:+.1f} %). Un signe négatif signifie une erreur plus faible que la baseline.")

tableau = metriques.rename(columns={"modele": "Modèle", "mae": "MAE", "rmse": "RMSE",
                                    "retenu": "Retenu"}).round(0)
st.dataframe(tableau, hide_index=True)

st.subheader("Prévision des 8 prochaines semaines")
futur = pred[pred["type"] == "futur"][["semaine", "ca_predit"]].copy()
futur["semaine"] = futur["semaine"].dt.date
futur["ca_predit"] = futur["ca_predit"].round(0)
st.dataframe(futur.rename(columns={"semaine": "Semaine du", "ca_predit": "CA prévu (R$)"}),
             hide_index=True)
