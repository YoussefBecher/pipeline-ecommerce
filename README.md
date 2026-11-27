# Conteneurisation d'un pipeline de données pour l'analyse décisionnelle

Pipeline décisionnel (BI) complet, entièrement conteneurisé avec **Docker Compose** :
ETL → entrepôt de données PostgreSQL (schéma en étoile) → prévision des ventes (machine learning)
→ API REST → tableaux de bord. Cas d'usage : **e-commerce**, avec le jeu de données public
[Olist](https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce) (≈ 100 000 commandes, Brésil, 2016-2018).
Le jeu de données est interchangeable : le projet porte sur le **pipeline**, pas sur Olist.

Une simulation **CloudSim 3.0.3** (dossier `cloudsim-pipeline/`) étudie le dimensionnement de l'infrastructure.

## Aperçu

![Tableau de bord, mode clair](docs/dashboard-clair.png)
![Tableau de bord, mode sombre](docs/dashboard-sombre.png)
![Prévision des ventes](docs/dashboard-prevision.png)

## Architecture

```mermaid
flowchart LR
    CSV[(CSV Olist<br/>data/)] --> ETL[etl<br/>Python / pandas]
    ETL --> DWH[(dwh<br/>PostgreSQL 16)]
    DWH --> ML[ml-train<br/>scikit-learn]
    ML --> DWH
    DWH --> API[api<br/>FastAPI]
    DWH --> DASH[dashboard<br/>Streamlit]
    DWH -. optionnel .-> BI[bi<br/>Metabase]
    API --> FRONT[frontend<br/>React + TypeScript + Tailwind<br/>nginx]
```

| Service | Rôle | Port hôte |
|---|---|---|
| `dwh` | Entrepôt PostgreSQL (volume persistant `dwh_data`) | 5433 |
| `etl` | Extraction des CSV, transformation, chargement, contrôles qualité (s'arrête à la fin) | – |
| `ml-train` | Prévision hebdomadaire du CA (démarre après l'ETL, s'arrête à la fin) | – |
| `api` | API REST FastAPI (documentation interactive sur `/docs`) | 8001 |
| `frontend` | Tableau de bord React, proxy nginx vers l'API | **8088** |
| `dashboard` | Tableau de bord Streamlit | 8501 |
| `bi` | Metabase (optionnel, profil `metabase`) | 3001 |

## Lancer le projet

Prérequis : Docker Desktop, et les CSV Olist dans `data/`
(télécharger l'archive sur Kaggle et en extraire les fichiers CSV ; le pipeline en utilise 8 : commandes, articles, produits,
clients, vendeurs, paiements, avis et la traduction des catégories).

```bash
docker compose build etl
docker compose up -d dwh            # attendre l'état « healthy » (docker compose ps)
docker compose run --rm --no-deps etl
docker compose run --rm --no-deps ml-train
docker compose up -d api frontend dashboard
docker compose restart frontend     # nginx doit re-résoudre l'adresse de l'API
```

- Tableau de bord React : http://localhost:8088
- Tableau de bord Streamlit : http://localhost:8501
- API : http://localhost:8001/docs
- Metabase (optionnel) : `docker compose --profile metabase up -d bi`, puis http://localhost:3001

Sur une machine peu dotée en mémoire, construire les images **une par une**
(`docker compose build api`, puis `frontend`, etc.).

## Entrepôt de données : schéma en étoile

```mermaid
erDiagram
    dim_client  ||--o{ fact_commandes : "customer_id"
    dim_produit ||--o{ fact_commandes : "product_id"
    dim_vendeur ||--o{ fact_commandes : "seller_id"
    dim_temps   ||--o{ fact_commandes : "date = date_commande"
    fact_commandes ||--o{ fact_paiements : "order_id"
    fact_commandes ||--o{ fact_avis : "order_id"
    fact_commandes {
        text order_id
        text customer_id
        text product_id
        text seller_id
        date date_commande
        float price
        float freight_value
        float delai_livraison_j
        bool en_retard
    }
    fact_paiements {
        text order_id
        int payment_sequential
        text payment_type
        int payment_installments
        float payment_value
    }
    fact_avis {
        text review_id
        text order_id
        int review_score
        date date_avis
    }
    dim_client {
        text customer_id
        text customer_state
        text customer_city
    }
    dim_produit {
        text product_id
        text categorie
    }
    dim_vendeur {
        text seller_id
        text seller_state
        text seller_city
    }
    dim_temps {
        date date
        int annee
        int mois
        int jour
        int trimestre
    }
```

- **Grain de `fact_commandes`** : un article commandé (les commandes annulées sont exclues).
- `fact_paiements` et `fact_avis` se rattachent aux commandes retenues via `order_id`.
- `dim_temps` est alimentée par les dates de commande ; les faits portent aussi `date_commande`.
- Des index sont créés sur les clés de jointure. Six contrôles qualité s'affichent à la fin de l'ETL
  (intégrité référentielle, doublons, valeurs manquantes) ; chacun doit valoir 0.

## Glossaire des indicateurs (KPI)

| Indicateur | Définition | Table(s) source |
|---|---|---|
| Chiffre d'affaires (CA) | Somme de `price` (hors frais de port) | `fact_commandes` |
| Commandes | Nombre de `order_id` distincts | `fact_commandes` |
| Panier moyen | CA ÷ nombre de commandes | `fact_commandes` |
| Livraisons en retard | Part des articles livrés après la date estimée (`en_retard`) ; les articles non livrés sont ignorés | `fact_commandes` |
| Délai de livraison | Jours entre l'achat et la livraison client | `fact_commandes` |
| Note moyenne | Moyenne de `review_score` (1 à 5) des commandes filtrées | `fact_avis` |
| Modes de paiement | Montant payé par `payment_type` | `fact_paiements` |
| CA par État (vendeur) | Somme de `price` par `seller_state` | `fact_commandes`, `dim_vendeur` |
| Tendance | Variation du dernier mois par rapport au mois précédent : en % (CA, commandes, panier), en points (retard), absolue (note) | calculée dans le frontend |

Les filtres (période, catégorie, État du client) s'appliquent à tous les indicateurs ci-dessus,
sauf le « Top 10 des catégories », qui ignore volontairement le filtre catégorie pour permettre la comparaison.
La période par défaut va de janvier 2017 à août 2018, car le volume est trop faible en dehors.

## Prévision des ventes

- **Cible** : CA hebdomadaire (86 semaines, du 2017-01-02 au 2018-08-20), horizon de 8 semaines.
- **Variables** : CA des semaines précédentes (lag 1, 2, 4, moyenne sur 4 semaines), nombre de
  commandes de la semaine précédente, indicateur « semaine du Black Friday », semaine de l'année, mois.
- **Évaluation** : test sur les 12 dernières semaines, comparé à une **baseline** (CA de la semaine précédente).
  Le modèle retenu est celui de plus faible RMSE.

| Modèle | MAE (R$) | RMSE (R$) |
|---|---|---|
| Baseline (semaine précédente) | 31 000 | 43 823 |
| Ridge | 36 420 | 47 439 |
| **Gradient Boosting (retenu)** | 36 893 | **42 448** |

**Lecture honnête** : Gradient Boosting améliore la RMSE de 3,1 % mais dégrade la MAE de 19 % par
rapport à la baseline. Le gain est donc faible et partiel. Avec seulement 86 semaines et un seul
Black Friday dans la série, ce résultat est attendu. La valeur du livrable est la chaîne complète
(variables, comparaison à une baseline, écriture des prévisions dans l'entrepôt, affichage), plus que
la précision. Pistes : validation à origine glissante, plus d'historique, variables calendaires et promotionnelles.

## Simulation CloudSim 3.0.3

Dans `cloudsim-pipeline/` : chaque service est modélisé par une VM, chaque tâche par un cloudlet, avec des durées
**mesurées** sur le pipeline (`mesurer.ps1`). Six expériences (charge normale / pic, ordonnancement TimeShared /
SpaceShared, placement répartition / regroupement, 1 / 2 / 4 hôtes, renforcement du `dwh`, renforcement de l'`api`),
5 répétitions chacune.

![Résultats CloudSim](docs/cloudsim-resultats.png)

Conclusions principales : le pic de charge fait chuter le taux de requêtes servies en moins d'une seconde de 98 % à 37 % ;
le goulot d'étranglement est à deux étages (`api` puis `dwh`) : renforcer l'un des deux ne suffit pas, les deux ensemble
ramènent ce taux à 97 % ; passer de 2 à 4 hôtes n'apporte rien et le regroupement des VM donne les mêmes performances que la
répartition avec moitié moins d'hôtes. L'ETL passe l'essentiel de son temps à charger la base (198 s contre 6 s de
transformation). Limites et détails (dont la sensibilité aux mesures) : `cloudsim-pipeline/README.md`.

## Structure du dépôt

```
docker-compose.yml        orchestration des services
mesurer.ps1               mesure les durées réelles du pipeline (calibration de CloudSim)
data/                     CSV Olist (non versionnés)
etl/                      load_olist.py : extraction, transformation, chargement, contrôles
ml/                       train.py : prévision hebdomadaire
api/                      main.py (routes), requetes.py (SQL paramétré)
frontend/                 React + TypeScript + Tailwind CSS, servi par nginx
dashboard/                tableau de bord Streamlit
cloudsim-pipeline/        simulation CloudSim 3.0.3
docs/                     captures d'écran
```

## Limites et perspectives

- Chargement complet à chaque exécution (pas d'incrémental, pas d'historisation des dimensions).
- Pas d'orchestrateur : l'ordre des services est géré par `depends_on` ; **Airflow** serait la suite logique
  pour planifier les chargements.
- Dimension temps minimale (pas de jours fériés ni de libellés).
- Prévision globale uniquement (pas par catégorie ou par État) et indépendante des filtres du tableau de bord.
- **Sécurité** : les identifiants `admin/admin` de PostgreSQL et le port 5433 exposé sont réservés au
  développement local. En production : secrets Docker ou variables d'environnement, port non exposé,
  utilisateur en lecture seule pour l'API.
- Suivi des expériences ML (MLflow) non mis en place.

## Données et licences

Jeu de données Olist : licence CC BY-NC-SA 4.0 (Kaggle). Les CSV ne sont pas redistribués dans ce dépôt.
Bibliothèque CloudSim 3.0.3 : LGPL (https://github.com/Cloudslab/cloudsim).
