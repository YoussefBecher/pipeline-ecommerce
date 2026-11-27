"""Prevision hebdomadaire du chiffre d'affaires (Olist).

Lit fact_commandes dans le DWH, entraine plusieurs modeles, les compare a une
baseline simple (valeur de la semaine precedente) sur les 12 dernieres semaines,
retient le meilleur (plus faible RMSE), puis ecrit dans le DWH :
  - fact_predictions : ca reel, ca predit, ca baseline par semaine
  - model_metrics    : MAE / RMSE de chaque modele

Variables explicatives : CA des semaines precedentes (lag1, lag2, lag4, moyenne
sur 4 semaines), nombre de commandes de la semaine precedente, indicateur de
semaine du Black Friday, semaine de l'annee et mois.
"""
import os

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

# Periode exploitable d'Olist : avant 2017 et apres aout 2018, le volume est trop faible
DEBUT = "2017-01-02"
FIN = "2018-08-26"
TEST_SEMAINES = 12
HORIZON = 8
FEATURES = ["lag1", "lag2", "lag4", "moy4", "cmd_lag1", "black_friday", "semaine", "mois"]


def vendredi_noir(annee):
    """Black Friday = lendemain du 4e jeudi de novembre."""
    premier = pd.Timestamp(year=annee, month=11, day=1)
    premier_jeudi = premier + pd.Timedelta(days=(3 - premier.weekday()) % 7)
    return premier_jeudi + pd.Timedelta(days=21 + 1)


def est_semaine_black_friday(debut_semaine):
    """1 si la semaine (du lundi au dimanche) contient le Black Friday, sinon 0."""
    bf = vendredi_noir(debut_semaine.year)
    return int(debut_semaine <= bf < debut_semaine + pd.Timedelta(days=7))


def serie_hebdo(df):
    """df : colonnes d (date), price, order_id. Retourne CA et nb de commandes par semaine."""
    df = df.copy()
    df["d"] = pd.to_datetime(df["d"])
    df = df[(df["d"] >= DEBUT) & (df["d"] <= FIN)]
    groupe = df.set_index("d").resample("W-MON", label="left", closed="left")
    return pd.DataFrame({"ca": groupe["price"].sum(),
                         "commandes": groupe["order_id"].nunique().astype(float)})


def variables(h):
    """Variables explicatives construites a partir du passe (h : colonnes ca, commandes)."""
    return pd.DataFrame({
        "lag1": h["ca"].shift(1),
        "lag2": h["ca"].shift(2),
        "lag4": h["ca"].shift(4),
        "moy4": h["ca"].shift(1).rolling(4).mean(),
        "cmd_lag1": h["commandes"].shift(1),
        "black_friday": [est_semaine_black_friday(d) for d in h.index],
        "semaine": h.index.isocalendar().week.values.astype(int),
        "mois": h.index.month,
    }, index=h.index)


def evaluer(y_vrai, y_pred):
    return (mean_absolute_error(y_vrai, y_pred),
            float(np.sqrt(mean_squared_error(y_vrai, y_pred))))


def prevoir_futur(modele, h, horizon):
    """Prevision recursive : chaque semaine prevue sert de retard pour la suivante.

    Le nombre de commandes futur est estime a partir du CA prevu et du panier moyen
    des 8 dernieres semaines.
    """
    hist = h.copy()
    lignes = []
    for _ in range(horizon):
        date = hist.index[-1] + pd.Timedelta(weeks=1)
        panier = (hist["ca"] / hist["commandes"]).tail(8).mean()
        vide = pd.DataFrame({"ca": [np.nan], "commandes": [np.nan]}, index=[date])
        x = variables(pd.concat([hist, vide])).iloc[[-1]][FEATURES]
        valeur = max(float(modele.predict(x)[0]), 0.0)
        nouvelle = pd.DataFrame({"ca": [valeur], "commandes": [valeur / panier]}, index=[date])
        hist = pd.concat([hist, nouvelle])
        lignes.append((date, valeur))
    return lignes


def entrainer(h):
    """Retourne (table fact_predictions, table model_metrics)."""
    X = variables(h)
    data = X.dropna()
    y = h["ca"].loc[data.index]
    X_train, X_test = data.iloc[:-TEST_SEMAINES], data.iloc[-TEST_SEMAINES:]
    y_train, y_test = y.iloc[:-TEST_SEMAINES], y.iloc[-TEST_SEMAINES:]

    modeles = {
        "Ridge": make_pipeline(StandardScaler(), Ridge(alpha=10.0)),
        "GradientBoosting": GradientBoostingRegressor(
            n_estimators=200, max_depth=2, learning_rate=0.05, random_state=0),
    }

    mae_b, rmse_b = evaluer(y_test, X_test["lag1"])
    resultats = [{"modele": "Baseline (semaine précédente)",
                  "mae": mae_b, "rmse": rmse_b, "retenu": False}]
    predictions = {}
    for nom, m in modeles.items():
        m.fit(X_train[FEATURES], y_train)
        pred = m.predict(X_test[FEATURES])
        mae, rmse = evaluer(y_test, pred)
        resultats.append({"modele": nom, "mae": mae, "rmse": rmse, "retenu": False})
        predictions[nom] = pred

    # Choix sur la RMSE : elle penalise davantage les grosses erreurs, ce qui compte
    # pour planifier (stocks, logistique). La MAE est affichee a cote.
    candidats = [r for r in resultats if r["modele"] in modeles]
    meilleur = min(candidats, key=lambda r: r["rmse"])
    meilleur["retenu"] = True
    nom_retenu = meilleur["modele"]

    # Table fact_predictions : historique + test + futur
    pred_df = pd.DataFrame({"semaine": h.index.date, "ca_reel": h["ca"].values})
    pred_df["ca_predit"] = np.nan
    pred_df["ca_baseline"] = np.nan
    pred_df["type"] = "historique"
    pred_df = pred_df.set_index("semaine")
    for date, p, b in zip(X_test.index.date, predictions[nom_retenu], X_test["lag1"]):
        pred_df.loc[date, ["ca_predit", "ca_baseline", "type"]] = [p, b, "test"]
    pred_df = pred_df.reset_index()

    # Reentrainement sur toutes les donnees pour prevoir le futur
    final = modeles[nom_retenu]
    final.fit(data[FEATURES], y)
    futur = prevoir_futur(final, h, HORIZON)
    futur_df = pd.DataFrame({
        "semaine": [d.date() for d, _ in futur],
        "ca_reel": np.nan,
        "ca_predit": [v for _, v in futur],
        "ca_baseline": np.nan,
        "type": "futur",
    })
    table_pred = pd.concat([pred_df, futur_df], ignore_index=True)
    table_pred["modele"] = nom_retenu
    return table_pred, pd.DataFrame(resultats)


def main():
    import time
    from sqlalchemy import create_engine

    debut = time.perf_counter()

    engine = create_engine(os.environ["DB_URL"])
    df = pd.read_sql("SELECT date_commande::date AS d, price, order_id FROM fact_commandes", engine)
    h = serie_hebdo(df)
    print(f"Serie hebdomadaire : {len(h)} semaines ({h.index.min().date()} -> {h.index.max().date()})")
    print("Semaines Black Friday dans la serie :",
          [d.date().isoformat() for d in h.index if est_semaine_black_friday(d)])

    table_pred, metriques = entrainer(h)
    with engine.begin() as conn:
        table_pred.to_sql("fact_predictions", conn, if_exists="replace", index=False)
        metriques.to_sql("model_metrics", conn, if_exists="replace", index=False)

    print(metriques.round(1).to_string(index=False))
    print("Predictions ecrites dans fact_predictions :", len(table_pred), "lignes")
    print(f"DUREE_ML_S={time.perf_counter() - debut:.1f}")


if __name__ == "__main__":
    main()
