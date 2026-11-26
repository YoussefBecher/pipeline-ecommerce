"""Requetes SQL de l'API (module sans dependance, pour pouvoir les tester).

Les valeurs saisies par l'utilisateur ne sont jamais concatenees dans le SQL :
elles passent par des parametres lies (:debut, :fin, :categorie, :etat).
"""
from datetime import date

DEBUT_DEFAUT = date(2017, 1, 1)
FIN_DEFAUT = date(2018, 8, 31)

BASE = """FROM fact_commandes f
JOIN dim_produit p ON p.product_id = f.product_id
JOIN dim_client c ON c.customer_id = f.customer_id"""


def filtre(debut=None, fin=None, categorie=None, etat=None, sans_categorie=False):
    """Retourne (clause WHERE, parametres) pour les filtres actifs."""
    conditions = ["f.date_commande::date BETWEEN :debut AND :fin"]
    params = {"debut": debut or DEBUT_DEFAUT, "fin": fin or FIN_DEFAUT}
    if categorie and not sans_categorie:
        conditions.append("p.categorie = :categorie")
        params["categorie"] = categorie
    if etat:
        conditions.append("c.customer_state = :etat")
        params["etat"] = etat
    return " AND ".join(conditions), params


def commandes_filtrees(where):
    return f"SELECT DISTINCT f.order_id {BASE} WHERE {where}"


def sql_mensuel(where):
    return f"""
        SELECT date_trunc('month', f.date_commande::date)::date AS mois,
               SUM(f.price) AS ca,
               COUNT(DISTINCT f.order_id) AS commandes,
               AVG(f.en_retard::int)::float AS taux_retard
        {BASE}
        WHERE {where}
        GROUP BY 1 ORDER BY 1
    """


def sql_totaux(where):
    return f"""
        SELECT SUM(f.price) AS ca,
               COUNT(DISTINCT f.order_id) AS commandes,
               AVG(f.en_retard::int)::float AS taux_retard,
               AVG(f.delai_livraison_j)::float AS delai_moyen
        {BASE}
        WHERE {where}
    """


def sql_notes_mensuelles(where):
    return f"""
        SELECT date_trunc('month', a.date_commande::date)::date AS mois,
               AVG(a.review_score)::float AS note
        FROM fact_avis a
        WHERE a.order_id IN ({commandes_filtrees(where)})
        GROUP BY 1 ORDER BY 1
    """


def sql_note_totale(where):
    return f"""
        SELECT AVG(a.review_score)::float AS note
        FROM fact_avis a
        WHERE a.order_id IN ({commandes_filtrees(where)})
    """


def sql_top_categories(where):
    return f"""
        SELECT p.categorie, SUM(f.price) AS ca
        {BASE}
        WHERE {where}
        GROUP BY 1 ORDER BY 2 DESC LIMIT 10
    """


def sql_paiements(where):
    return f"""
        SELECT fp.payment_type,
               COUNT(DISTINCT fp.order_id) AS commandes,
               SUM(fp.payment_value) AS montant
        FROM fact_paiements fp
        WHERE fp.order_id IN ({commandes_filtrees(where)})
        GROUP BY 1 ORDER BY 3 DESC
    """


def sql_notes(where):
    return f"""
        SELECT a.review_score AS note, COUNT(*) AS avis
        FROM fact_avis a
        WHERE a.order_id IN ({commandes_filtrees(where)})
        GROUP BY 1 ORDER BY 1
    """


def sql_note_livraison(where):
    return f"""
        SELECT CASE WHEN l.en_retard THEN 'En retard' ELSE 'A l''heure' END AS livraison,
               ROUND(AVG(a.review_score)::numeric, 2) AS note,
               COUNT(*) AS avis
        FROM fact_avis a
        JOIN (SELECT f.order_id, BOOL_OR(f.en_retard) AS en_retard
              {BASE} WHERE {where} GROUP BY f.order_id) l ON l.order_id = a.order_id
        GROUP BY 1 ORDER BY 1 DESC
    """


def sql_etats_vendeurs(where):
    return f"""
        SELECT v.seller_state AS etat, SUM(f.price) AS ca
        {BASE}
        JOIN dim_vendeur v ON v.seller_id = f.seller_id
        WHERE {where}
        GROUP BY 1 ORDER BY 2 DESC LIMIT 10
    """


SQL_CATEGORIES = "SELECT DISTINCT categorie FROM dim_produit ORDER BY 1"
SQL_ETATS = "SELECT DISTINCT customer_state FROM dim_client ORDER BY 1"
