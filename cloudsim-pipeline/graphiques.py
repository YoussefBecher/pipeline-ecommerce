"""Genere resultats/graphiques_cloudsim.png a partir du CSV (optionnel : necessite pandas + matplotlib)."""
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

entree = sys.argv[1] if len(sys.argv) > 1 else "resultats/resultats_cloudsim.csv"
sortie = sys.argv[2] if len(sys.argv) > 2 else "resultats/graphiques_cloudsim.png"

df = pd.read_csv(entree, sep=";", decimal=",")
# B1 = D2 = A2 (meme scenario, repete pour la lisibilite des tableaux) : on ne les trace qu'une fois
df = df[~df["scenario"].isin(["B1 TimeShared", "D2 2 hotes"])].reset_index(drop=True)
etiquettes = df["scenario"].str.replace(r"^[A-F]\d ", "", regex=True)
etiquettes = df["scenario"].str[:2] + " " + etiquettes
couleurs = {"A": "#4f46e5", "B": "#0d9488", "C": "#d97706", "D": "#dc2626", "E": "#059669", "F": "#7c3aed"}
c = [couleurs[e] for e in df["experience"]]

fig, axes = plt.subplots(1, 3, figsize=(16, 7), sharey=True)
panneaux = [
    ("api_moy_s", "Temps de réponse moyen d'une requête (s)", True),
    ("api_p95_s", "Temps de réponse au 95e centile (s)", True),
    ("sla_pct", "Requêtes servies en moins de 1 s (%)", False),
]
y = range(len(df))
for ax, (col, titre, log) in zip(axes, panneaux):
    barres = ax.barh(list(y), df[col], color=c)
    ax.set_title(titre, fontsize=11)
    if log:
        ax.set_xscale("log")
    for b, v in zip(barres, df[col]):
        ax.text(b.get_width() * (1.05 if log else 1) + (0 if log else 1), b.get_y() + b.get_height() / 2,
                f"{v:.1f}" if v >= 10 else f"{v:.2f}" if col != "sla_pct" else f"{v:.0f} %", va="center", fontsize=9)
    ax.grid(axis="x", alpha=0.3)
    ax.spines[["top", "right"]].set_visible(False)
axes[0].set_yticks(list(y))
axes[0].set_yticklabels(etiquettes)
axes[0].invert_yaxis()
axes[2].set_xlim(0, 115)
fig.suptitle("CloudSim 3.0.3 – pipeline conteneurisé : effet de la charge, de l'ordonnancement, "
             "du placement et du dimensionnement", fontsize=12)
fig.tight_layout()
fig.savefig(sortie, dpi=150)
print("Graphique ecrit :", sortie)
