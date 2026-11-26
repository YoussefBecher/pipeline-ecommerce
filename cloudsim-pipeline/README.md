# Simulation CloudSim 3.0.3 du pipeline conteneurisé

Cette simulation répond à la question : **comment le pipeline Docker Compose
(ETL → PostgreSQL → ML → API → dashboards) se comporte-t-il quand la charge
augmente, et comment le dimensionner ?**

## Lancer

Prérequis : un JDK (8 ou plus ; testé avec Java 21). La bibliothèque
`lib/cloudsim-3.0.3.jar` est la version officielle (https://github.com/Cloudslab/cloudsim).

- Windows : double-cliquer sur `lancer.bat` (ou `.\lancer.bat` dans PowerShell)
- Linux / macOS : `./lancer.sh`
- Eclipse / NetBeans : créer un projet Java, ajouter `lib/cloudsim-3.0.3.jar` au
  classpath, copier le contenu de `src/`, exécuter `PipelineSim`.

Durée : quelques secondes. Sortie : tableau dans la console et
`resultats/resultats_cloudsim.csv` (séparateur `;`, décimale `,` : s'ouvre
directement dans Excel en français).
Graphique optionnel : `python graphiques.py` (pandas + matplotlib).

## Correspondance pipeline ↔ CloudSim

| Pipeline Docker | CloudSim | Détail |
|---|---|---|
| Service (dwh, etl, ml-train, api, frontend, dashboard) | `Vm` | 4, 2, 2, 2, 1, 1 cœurs de 1000 MIPS |
| Serveur physique | `Host` (8 cœurs × 1000 MIPS, 32 Go) | `VmSchedulerTimeSharedOverSubscription` |
| Tâche / requête | `Cloudlet` | longueur en millions d'instructions (MI) |
| Placement des conteneurs | `VmAllocationPolicy` | classe `PlacementPolicy` (2 modes) |
| Ordonnancement dans un conteneur | `CloudletScheduler` | `TimeShared` ou `SpaceShared` |

Charge de travail (durée simulée 300 s) :
- **ETL** : 90 000 MI sur `etl` à t = 0, puis 100 000 MI de chargement sur `dwh` à t = 90 s.
- **ML** : 80 000 MI sur `ml-train` à t = 190 s.
- **Requêtes API** : arrivées de Poisson, 3 req/s en charge normale ; en **pic**,
  +15 req/s entre 100 et 160 s. Chaque requête = frontend (20 MI) + api (100 MI) +
  requête dwh (200 MI), avec un coût variable (×0,5 à ×1,5).
- **Dashboard Streamlit** : un rafraîchissement toutes les 10 s (1 500 MI + 4 000 MI sur dwh).

Chaque scénario est répété 5 fois (graines 42 à 46) et les résultats sont moyennés.
Une requête est « satisfaite » si elle dure ≤ 1 s (SLA).

## Résultats (moyenne de 5 répétitions)

| Scénario | Rép. moy. (s) | p95 (s) | SLA ≤ 1 s | Fin ETL (s) | Durée ML (s) | CPU hôtes | Hôtes utilisés |
|---|---|---|---|---|---|---|---|
| A1 charge normale (2 hôtes) | 0,22 | 0,34 | 100 % | 190,8 | 80,0 | 14,9 % | 2 |
| A2 **pic de charge** (2 hôtes) | 1,49 | 4,19 | 49,5 % | 245,6 | 80,0 | 20,8 % | 2 |
| B2 pic, **SpaceShared** | 21,17 | 53,22 | 26,6 % | 190,1 | 80,0 | 20,8 % | 2 |
| C1 pic, placement **répartition** (4 hôtes) | 1,49 | 4,19 | 49,5 % | 245,6 | 80,0 | 10,4 % | 4 |
| C2 pic, placement **regroupement** (4 hôtes) | 1,49 | 4,19 | 49,5 % | 245,6 | 80,0 | 20,8 % | 2 |
| D1 pic, **1 hôte** | 14,28 | 38,71 | 32,8 % | 344,5 | 120,1 | 36,2 % | 1 |
| D3 pic, **4 hôtes** | 1,49 | 4,19 | 49,5 % | 245,6 | 80,0 | 10,4 % | 4 |
| E1 pic, **dwh 8 cœurs**, 2 hôtes | 0,61 | 1,77 | 80,2 % | 192,5 | 80,0 | 20,8 % | 2 |

(B1 = D2 = A2 : même scénario répété pour la lisibilité du CSV. Graphique : `resultats/graphiques_cloudsim.png`.)

## Lecture des résultats

1. **Le pic de charge dégrade fortement le service** : le SLA passe de 100 % à 49,5 %
   et le chargement ETL est retardé de ~55 s (il partage le dwh avec les requêtes).
2. **TimeShared vs SpaceShared** : SpaceShared protège les tâches batch (l'ETL finit à
   190 s, comme sans pic) mais les requêtes attendent en file derrière les longues
   tâches : 21 s en moyenne. TimeShared partage la puissance et garde des temps
   de réponse bien meilleurs. Pour un service interactif, TimeShared est préférable ici.
3. **Placement** : répartition et regroupement donnent les mêmes performances tant que
   les VM tiennent dans la capacité des hôtes ; le **regroupement utilise 2 hôtes au lieu
   de 4** (autant d'heures-hôte en moins, donc moins d'énergie).
4. **Passage à l'échelle** : un seul hôte est sur-souscrit (12 000 MIPS demandés pour
   8 000 disponibles) et tout ralentit (ML : 120 s au lieu de 80 s). Mais **passer de 2 à 4
   hôtes n'apporte rien** : le goulot d'étranglement est le service `dwh`, pas le nombre de machines.
5. **Renforcer le goulot** : donner 8 cœurs au dwh fait passer le SLA de 49,5 % à 80,2 %
   et ramène l'ETL à 192 s, sans ajouter d'hôte. Recommandation : 2 hôtes avec
   regroupement et un dwh renforcé (ou répliques en lecture) ; les 4 hôtes ne sont utilisés qu'à 10 %.

## Limites (à mentionner dans le rapport)

- Les longueurs de tâches sont des **hypothèses d'ordre de grandeur**, pas des mesures.
  Pour calibrer : mesurer les durées réelles (`docker compose run` chronométré, `docker stats`)
  et ajuster les constantes `MI_*` en tête de `PipelineSim.java`.
- Les dépendances entre cloudlets d'une requête sont simplifiées : frontend, api et dwh
  s'exécutent en parallèle (la durée de la requête est celle du plus long).
- Les dates de début du chargement ETL et du ML sont fixes (pas de dépendance dynamique).
- La sur-souscription CloudSim répartit la puissance d'un hôte de façon **statique**
  entre ses VM, selon leur demande, quelle que soit leur activité réelle.
- Le « coût » du CSV est le tarif × temps d'occupation CPU des cloudlets (convention CloudSim) :
  il augmente quand les tâches sont ralenties ; ce n'est pas une facture réelle.
- Pas de réseau, de disque ni de migration de VM simulés.

## Fichiers

- `src/PipelineSim.java` : scénarios, charge de travail, métriques, export CSV
- `src/RequestBroker.java` : courtier qui soumet chaque cloudlet à sa date d'arrivée (CloudSim 3.0.3 soumet tout à t = 0 par défaut)
- `src/PlacementPolicy.java` : politiques de placement répartition / regroupement
