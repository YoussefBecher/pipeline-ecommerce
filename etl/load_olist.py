"""ETL Olist -> entrepot de donnees PostgreSQL (schema en etoile).

Tables produites :
  dim_client, dim_produit, dim_vendeur, dim_temps
  fact_commandes  (grain : un article commande)
  fact_paiements  (grain : un paiement)
  fact_avis       (grain : un avis client)
"""
import os

import pandas as pd

D = "/data/"

INDEX = [
    "CREATE INDEX IF NOT EXISTS idx_fc_order ON fact_commandes (order_id)",
    "CREATE INDEX IF NOT EXISTS idx_fc_produit ON fact_commandes (product_id)",
    "CREATE INDEX IF NOT EXISTS idx_fc_vendeur ON fact_commandes (seller_id)",
    "CREATE INDEX IF NOT EXISTS idx_fc_client ON fact_commandes (customer_id)",
    "CREATE INDEX IF NOT EXISTS idx_dp_produit ON dim_produit (product_id)",
    "CREATE INDEX IF NOT EXISTS idx_dc_client ON dim_client (customer_id)",
    "CREATE INDEX IF NOT EXISTS idx_dv_vendeur ON dim_vendeur (seller_id)",
    "CREATE INDEX IF NOT EXISTS idx_fp_order ON fact_paiements (order_id)",
    "CREATE INDEX IF NOT EXISTS idx_fa_order ON fact_avis (order_id)",
]


def transformer(orders, items, products, customers, trans, sellers, payments, reviews):
    """Construit toutes les tables du schema en etoile a partir des CSV Olist."""
    # Dimensions
    dim_client = customers[["customer_id", "customer_unique_id",
                            "customer_city", "customer_state"]].drop_duplicates()

    dim_produit = products.merge(trans, on="product_category_name", how="left")
    dim_produit = dim_produit[["product_id", "product_category_name_english"]] \
        .rename(columns={"product_category_name_english": "categorie"})
    dim_produit["categorie"] = dim_produit["categorie"].fillna("unknown")

    dim_vendeur = sellers[["seller_id", "seller_city", "seller_state"]].drop_duplicates()

    # Table de faits : une ligne par article commande (commandes annulees exclues)
    fact = items.merge(orders, on="order_id")
    fact = fact[fact["order_status"] != "canceled"].copy()
    fact["date_commande"] = fact["order_purchase_timestamp"].dt.date
    fact["delai_livraison_j"] = (fact["order_delivered_customer_date"]
                                 - fact["order_purchase_timestamp"]).dt.days
    fact["en_retard"] = (fact["order_delivered_customer_date"]
                         > fact["order_estimated_delivery_date"])
    fact_commandes = fact[["order_id", "customer_id", "product_id", "seller_id",
                           "date_commande", "price", "freight_value",
                           "delai_livraison_j", "en_retard"]]

    # Dimension temps
    dates = pd.to_datetime(fact_commandes["date_commande"].unique())
    dim_temps = pd.DataFrame({"date": dates.date})
    dim_temps["annee"] = dates.year
    dim_temps["mois"] = dates.month
    dim_temps["jour"] = dates.day
    dim_temps["trimestre"] = dates.quarter

    # Paiements et avis, rattaches aux commandes retenues
    dates_cmd = fact_commandes[["order_id", "date_commande"]].drop_duplicates("order_id")

    fact_paiements = payments.merge(dates_cmd, on="order_id")[
        ["order_id", "payment_sequential", "payment_type",
         "payment_installments", "payment_value", "date_commande"]]

    fact_avis = reviews.merge(dates_cmd, on="order_id")
    fact_avis["date_avis"] = fact_avis["review_creation_date"].dt.date
    fact_avis = fact_avis[["review_id", "order_id", "review_score",
                           "date_commande", "date_avis"]]

    return {
        "dim_client": dim_client,
        "dim_produit": dim_produit,
        "dim_vendeur": dim_vendeur,
        "dim_temps": dim_temps,
        "fact_commandes": fact_commandes,
        "fact_paiements": fact_paiements,
        "fact_avis": fact_avis,
    }


def controles(t):
    """Controles qualite : chaque valeur doit idealement valoir 0."""
    fc = t["fact_commandes"]
    return {
        "articles sans client dans dim_client": int((~fc["customer_id"].isin(t["dim_client"]["customer_id"])).sum()),
        "articles sans produit dans dim_produit": int((~fc["product_id"].isin(t["dim_produit"]["product_id"])).sum()),
        "articles sans vendeur dans dim_vendeur": int((~fc["seller_id"].isin(t["dim_vendeur"]["seller_id"])).sum()),
        "clients en double dans dim_client": int(t["dim_client"]["customer_id"].duplicated().sum()),
        "prix manquants dans fact_commandes": int(fc["price"].isna().sum()),
        "avis sans note dans fact_avis": int(t["fact_avis"]["review_score"].isna().sum()),
    }


def charger(engine, tables):
    from sqlalchemy import text

    with engine.begin() as conn:
        for nom, df in tables.items():
            df.to_sql(nom, conn, if_exists="replace", index=False)
        for requete in INDEX:
            conn.execute(text(requete))


def main():
    import time
    from sqlalchemy import create_engine

    engine = create_engine(os.environ["DB_URL"])

    t0 = time.perf_counter()
    orders = pd.read_csv(D + "olist_orders_dataset.csv",
                         parse_dates=["order_purchase_timestamp",
                                      "order_delivered_customer_date",
                                      "order_estimated_delivery_date"])
    items = pd.read_csv(D + "olist_order_items_dataset.csv")
    products = pd.read_csv(D + "olist_products_dataset.csv")
    customers = pd.read_csv(D + "olist_customers_dataset.csv")
    trans = pd.read_csv(D + "product_category_name_translation.csv")
    sellers = pd.read_csv(D + "olist_sellers_dataset.csv")
    payments = pd.read_csv(D + "olist_order_payments_dataset.csv")
    reviews = pd.read_csv(D + "olist_order_reviews_dataset.csv",
                          parse_dates=["review_creation_date"])

    tables = transformer(orders, items, products, customers, trans, sellers, payments, reviews)
    t1 = time.perf_counter()
    charger(engine, tables)
    t2 = time.perf_counter()

    print("Tables chargees dans le DWH :")
    for nom, df in tables.items():
        print(f"  {nom:15s} {len(df):>8d} lignes")
    print("Controles qualite (0 = OK) :")
    for libelle, valeur in controles(tables).items():
        print(f"  {libelle:42s} {valeur}")
    print("ETL termine :", len(tables["fact_commandes"]), "lignes dans fact_commandes")
    # Durees lues par mesurer.ps1 pour calibrer la simulation CloudSim
    print(f"DUREE_ETL_TRANSFORMATION_S={t1 - t0:.1f}")
    print(f"DUREE_ETL_CHARGEMENT_S={t2 - t1:.1f}")


if __name__ == "__main__":
    main()
