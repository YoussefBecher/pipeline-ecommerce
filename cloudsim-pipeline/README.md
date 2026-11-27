# Simulation CloudSim 3.0.3 du pipeline conteneurisé

Cette simulation répond à la question : **comment le pipeline Docker Compose
(ETL → PostgreSQL → ML → API → dashboards) se comporte-t-il quand la charge
augmente, et où faut-il renforcer l'infrastructure ?**

## Lancer

Prérequis : un JDK (8 ou plus). La bibliothèque `lib/cloudsim-3.0.3.jar` est la version officielle
(https://github.com/Cloudslab/cloudsim).

- Windows : `.\lancer.bat` (compile pour Java 8 et suivants, puis lance la simulation)
- Linux / macOS : `./lancer.sh`
- Eclipse / NetBeans : projet Java, `lib/cloudsim-3.0.3.jar` au classpath, sources de `src/`, classe `PipelineSim`.

Durée : quelques secondes. Sortie : tableau dans la console et `resultats/resultats_cloudsim.csv`
(séparateur `;`, décimale `,` : s'ouvre directement dans Excel en français).
Graphique optionnel : `python graphiques.py` (pandas + matplotlib).

## Calibration avec des mesures réelles

`lancer.bat` lit `calibration.properties` s'il existe (la première ligne affichée indique la source des valeurs) ;
sinon il utilise des hypothèses par défaut. Pour (re)générer ce fichier depuis le dossier du projet, Docker démarré :

```powershell
powershell -ExecutionPolicy Bypass -File .\mesurer.ps1
```

Le script reconstruit les images `etl` et `ml-train`, relance l'ETL et le ML en les chronométrant, mesure une requête
type (SQL par `EXPLAIN ANALYZE`, API, frontend) et écrit `calibration.properties` et `resultats/docker_stats.txt`.

**Mesures utilisées pour les résultats ci-dessous** (PC de l'auteur, Docker Desktop sous Windows) :

| Grandeur | Valeur mesurée |
|---|---|
| ETL : lecture des CSV + transformation | 6,0 s |
| ETL : chargement dans PostgreSQL | **197,7 s** |
| ML : entraînement et prévision | 2,8 s |
| Requête type : SQL sur le dwh | 631 ms |
| Requête type : API hors SQL | 376 ms |
| Requête type : frontend (page statique) | 32 ms |
| Taux d'arrivée : normal / pic supplémentaire | 1,0 / 4,8 req/s (15 % / 90 % de la capacité du dwh) |

## Correspondance pipeline ↔ CloudSim

| Pipeline Docker | CloudSim | Détail |
|---|---|---|
| Service (dwh, etl, ml-train, api, frontend, dashboard) | `Vm` | 4, 2, 2, 2, 1, 1 cœurs de 1000 MIPS |
| Serveur physique | `Host` (8 cœurs × 1000 MIPS, 32 Go) | `VmSchedulerTimeSharedOverSubscription` |
| Tâche / requête | `Cloudlet` | durée mesurée × 1000 = longueur en MI |
| Placement des conteneurs | `VmAllocationPolicy` | classe `PlacementPolicy` (2 modes) |
| Ordonnancement dans un conteneur | `CloudletScheduler` | `TimeShared` ou `SpaceShared` |

Charge de travail (300 s simulées) : un ETL (transformation sur `etl`, puis chargement sur `dwh`), l'entraînement ML
une fois l'ETL terminé, un flux de requêtes API (arrivées de Poisson ; chaque requête = frontend + api + requête dwh,
coût variable de ×0,5 à ×1,5), un rafraîchissement du dashboard toutes les 10 s, et pour les scénarios « pic »
un surcroît de requêtes entre 100 et 160 s. Chaque scénario est répété 5 fois (graines 42 à 46), résultats moyennés.
Une requête est « satisfaite » si elle dure ≤ 1 s.

## Résultats (moyenne de 5 répétitions, calibration mesurée)

| Scénario | Rép. moy. (s) | p95 (s) | SLA ≤ 1 s | Dashboard (s) | Fin ETL (s) | CPU hôtes | Hôtes utilisés |
|---|---|---|---|---|---|---|---|
| A1 charge normale | 0,65 | 0,9 | 98,2 % | 4,0 | 204,6 | 13,8 % | 2 |
| A2 pic de charge | 5,35 | 13,9 | 37,4 % | 8,8 | 259,4 | 20,3 % | 2 |
| B2 SpaceShared | 10,80 | 26,4 | 31,9 % | 9,1 | 203,8 | 20,3 % | 2 |
| C1 repartition | 5,35 | 13,9 | 37,4 % | 8,8 | 259,4 | 10,2 % | 4 |
| C2 regroupement | 5,35 | 13,9 | 37,4 % | 8,8 | 259,4 | 20,3 % | 2 |
| D1 1 hote | 27,02 | 63,8 | 15,0 % | 28,0 | 411,8 | 29,4 % | 1 |
| D3 4 hotes | 5,35 | 13,9 | 37,4 % | 8,8 | 259,4 | 10,2 % | 4 |
| E1 dwh 8 coeurs, 2 hotes | 5,31 | 13,9 | 38,9 % | 4,0 | 205,1 | 20,3 % | 2 |
| E2 dwh 8 coeurs, 4 hotes | 5,31 | 13,9 | 38,9 % | 4,0 | 205,1 | 10,2 % | 4 |
| F1 api 4 coeurs, 2 hotes | 3,47 | 8,5 | 37,8 % | 8,8 | 259,4 | 20,3 % | 2 |
| F2 dwh 8 + api 4 coeurs, 4 hotes | 0,66 | 1,0 | 96,8 % | 4,0 | 205,1 | 10,2 % | 4 |

(Les scénarios B1 et D2 sont identiques à A2 ; ils figurent dans le CSV pour la lisibilité par expérience.
Graphique : `resultats/graphiques_cloudsim.png`.)

## Lecture des résultats

1. **Le pic de charge dégrade fortement le service** : le taux de requêtes servies en moins d'une seconde passe de
   98,2 % à 37,4 % et le temps de réponse moyen de 0,65 s à 5,35 s.
2. **TimeShared vs SpaceShared** : SpaceShared double le temps de réponse (10,8 s contre 5,35 s) mais protège le
   traitement batch (l'ETL finit à 204 s au lieu de 259 s). Le choix dépend de la priorité : service interactif ou
   fenêtre de chargement.
3. **Placement** : répartition et regroupement donnent les mêmes performances tant que les VM tiennent dans la
   capacité des hôtes ; le **regroupement utilise 2 hôtes au lieu de 4**.
4. **Nombre d'hôtes** : un seul hôte est sur-souscrit et tout ralentit (27 s en moyenne, ETL fini à 412 s) ;
   passer de 2 à 4 hôtes n'apporte rien.
5. **Le goulot d'étranglement est à deux étages.** Renforcer seulement le `dwh` (8 cœurs) accélère le dashboard (8,8 s → 4,0 s)
   et l'ETL (259 s → 205 s) mais pas les requêtes (5,3 s) ; renforcer seulement l'`api` (4 cœurs) les améliore à moitié
   (3,5 s). **Les deux ensemble** ramènent le service à 0,66 s en moyenne et 96,8 % de requêtes satisfaites.
6. **Sensibilité aux hypothèses** : avec les hypothèses initiales (API 100 ms, dwh 200 ms), renforcer le dwh seul suffisait.
   Les mesures réelles déplacent le goulot vers l'API. Calibrer a donc changé la recommandation, ce qui justifie la démarche.
7. **Constat sur l'ETL** : le chargement (197,7 s) pèse 30 fois plus que la transformation (6 s). Un chargement plus
   efficace (insertions groupées, `COPY`) réduirait la durée de l'ETL et sa gêne sur les requêtes pendant le pic.

## Limites (à mentionner dans le rapport)

- Le temps « API hors SQL » (376 ms) est une **différence entre deux mesures** faites depuis PowerShell à travers
  Docker Desktop : il inclut des délais réseau et client (la page statique du frontend en coûte déjà 32 ms) et surestime
  probablement le travail réel de l'API. La conclusion 5 en dépend ; à vérifier avec un profil de l'API (`docker stats`
  pendant une charge, ou un outil de test de charge).
- Les durées sont mesurées sur une seule machine et un seul passage (médiane de 5 à 30 mesures pour les requêtes).
- Dépendances simplifiées : frontend, api et dwh s'exécutent en parallèle pour une même requête (la durée est celle du plus long) ;
  le début du ML est fixé à la fin théorique de l'ETL.
- Le rafraîchissement du dashboard Streamlit (`dashboard_s`, `dwh_dashboard_s`) n'est pas mesuré : valeurs par défaut.
- La sur-souscription CloudSim répartit la puissance d'un hôte de façon **statique** entre ses VM, selon leur demande.
- Le « coût » du CSV est le tarif × temps d'occupation CPU (convention CloudSim), pas une facture réelle.
- Pas de réseau, de disque ni de migration de VM simulés.

## Fichiers

- `src/PipelineSim.java` : scénarios, charge de travail, métriques, export CSV
- `src/RequestBroker.java` : courtier qui soumet chaque cloudlet à sa date d'arrivée (CloudSim 3.0.3 soumet tout à t = 0 par défaut)
- `src/PlacementPolicy.java` : politiques de placement répartition / regroupement
- `calibration.properties` : durées mesurées (généré par `mesurer.ps1`)
