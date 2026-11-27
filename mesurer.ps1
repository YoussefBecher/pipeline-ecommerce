# Mesure les durees reelles du pipeline et ecrit cloudsim-pipeline\calibration.properties
# pour calibrer la simulation CloudSim.
#
# Usage, depuis le dossier du projet :   .\mesurer.ps1
# Duree : quelques minutes (reconstruit etl et ml-train, relance l'ETL puis le ML).
# Les tables de l'entrepot sont rechargees a l'identique (memes donnees).

$ErrorActionPreference = "Continue"
$inv = [System.Globalization.CultureInfo]::InvariantCulture

function Mediane($valeurs) {
    $t = @($valeurs | Sort-Object)
    return $t[[int][math]::Floor(($t.Count - 1) / 2)]
}

function Lire-Mesure($texte, $cle) {
    $m = [regex]::Match($texte, "$cle=([0-9.]+)")
    if (-not $m.Success) {
        throw "Mesure $cle introuvable : l'image n'est pas a jour (docker compose build etl / ml-train)."
    }
    return [double]::Parse($m.Groups[1].Value, $inv)
}

function Nombre($x, $decimales) {
    return ([math]::Round($x, $decimales)).ToString($inv)
}

function Attendre-Url($url, $essais) {
    for ($i = 0; $i -lt $essais; $i++) {
        try {
            Invoke-WebRequest -UseBasicParsing $url -TimeoutSec 5 | Out-Null
            return
        } catch {
            Start-Sleep -Seconds 2
        }
    }
    throw "Service injoignable : $url (verifier docker compose ps)"
}

function Latences-Url($url, $nombre) {
    Invoke-WebRequest -UseBasicParsing $url | Out-Null   # echauffement
    $mesures = @()
    for ($i = 0; $i -lt $nombre; $i++) {
        $t = Measure-Command { Invoke-WebRequest -UseBasicParsing $url | Out-Null }
        $mesures += $t.TotalMilliseconds
    }
    return $mesures
}

Write-Host "1/6  Construction des images etl et ml-train..." -ForegroundColor Cyan
# Sans tube (|) : docker build a besoin de la console pour son affichage
docker compose build etl
if ($LASTEXITCODE -ne 0) { throw "Echec de la construction de l'image etl." }
docker compose build ml-train
if ($LASTEXITCODE -ne 0) { throw "Echec de la construction de l'image ml-train." }

Write-Host "2/6  Demarrage de l'entrepot..." -ForegroundColor Cyan
docker compose up -d dwh | Out-Host
for ($i = 0; $i -lt 30; $i++) {
    $etat = (docker compose ps dwh --format "{{.Status}}") | Out-String
    if ($etat -match "healthy") { break }
    Start-Sleep -Seconds 2
}

Write-Host "3/6  Mesure de l'ETL (quelques minutes)..." -ForegroundColor Cyan
$sortieEtl = (docker compose run --rm --no-deps etl 2>&1) | Out-String
$etlS = Lire-Mesure $sortieEtl "DUREE_ETL_TRANSFORMATION_S"
$chargementS = Lire-Mesure $sortieEtl "DUREE_ETL_CHARGEMENT_S"

Write-Host "4/6  Mesure du ML..." -ForegroundColor Cyan
$sortieMl = (docker compose run --rm --no-deps ml-train 2>&1) | Out-String
$mlS = Lire-Mesure $sortieMl "DUREE_ML_S"

Write-Host "5/6  Mesure d'une requete (SQL, API, frontend)..." -ForegroundColor Cyan
docker compose up -d api frontend | Out-Host
Attendre-Url "http://localhost:8001/api/health" 30
Attendre-Url "http://localhost:8088/" 30

$sql = @"
EXPLAIN ANALYZE
SELECT date_trunc('month', f.date_commande::date)::date AS mois,
       SUM(f.price), COUNT(DISTINCT f.order_id), AVG(f.en_retard::int)::float
FROM fact_commandes f
JOIN dim_produit p ON p.product_id = f.product_id
JOIN dim_client c ON c.customer_id = f.customer_id
WHERE f.date_commande::date BETWEEN '2017-01-01' AND '2018-08-31'
GROUP BY 1 ORDER BY 1;
"@
$tempsSql = @()
for ($i = 0; $i -lt 6; $i++) {
    $texte = ($sql | docker compose exec -T dwh psql -U admin -d dwh -t 2>&1) | Out-String
    $m = [regex]::Match($texte, "Execution Time: ([0-9.]+) ms")
    if ($m.Success -and $i -gt 0) {   # la 1re execution (cache froid) est ecartee
        $tempsSql += [double]::Parse($m.Groups[1].Value, $inv)
    }
}
if ($tempsSql.Count -eq 0) { throw "Temps SQL introuvable (EXPLAIN ANALYZE n'a rien renvoye)." }
$dwhMs = Mediane $tempsSql

$latApi = Latences-Url "http://localhost:8001/api/ventes-mensuelles" 30
$latFront = Latences-Url "http://localhost:8088/" 30
$apiTotalMs = Mediane $latApi
$apiMs = [math]::Max($apiTotalMs - $dwhMs, 5)
$frontMs = [math]::Max((Mediane $latFront), 1)

# Taux d'arrivee : on garde le meme regime que les hypotheses par defaut
# (charge normale = 15 % de la capacite du dwh, charge normale + pic = 90 %).
$capacite = 4 / ($dwhMs / 1000.0)          # requetes/s que 4 coeurs de dwh peuvent absorber
$tauxNormal = [math]::Round(0.15 * $capacite, 1)
$tauxPic = [math]::Round(0.75 * $capacite, 1)

Write-Host "6/6  Ecriture de la calibration..." -ForegroundColor Cyan
$dossier = Join-Path $PSScriptRoot "cloudsim-pipeline"
$fichier = Join-Path $dossier "calibration.properties"
$date = Get-Date -Format "yyyy-MM-dd HH:mm"
$lignes = @(
    "# Calibration CloudSim - mesures reelles du pipeline ($date)",
    "# Durees en secondes (1 coeur) ; requetes en millisecondes.",
    "etl_s=$(Nombre $etlS 1)",
    "chargement_s=$(Nombre $chargementS 1)",
    "ml_s=$(Nombre $mlS 1)",
    "front_ms=$(Nombre $frontMs 1)",
    "api_ms=$(Nombre $apiMs 1)",
    "dwh_ms=$(Nombre $dwhMs 1)",
    "# Taux d'arrivee deduits de la capacite du dwh ($(Nombre $capacite 1) req/s) : 15 % en charge normale,",
    "# 90 % au total pendant le pic. A modifier librement.",
    "taux_normal=$(Nombre $tauxNormal 1)",
    "taux_pic=$(Nombre $tauxPic 1)"
)
Set-Content -Path $fichier -Value $lignes -Encoding ASCII

# Instantane des ressources des conteneurs (CPU / memoire), pour le rapport
$statsFichier = Join-Path $dossier "resultats\docker_stats.txt"
New-Item -ItemType Directory -Force -Path (Split-Path $statsFichier) | Out-Null
(docker stats --no-stream) | Out-File -FilePath $statsFichier -Encoding utf8

Write-Host ""
Write-Host "Mesures :" -ForegroundColor Green
Write-Host ("  ETL transformation : {0} s | chargement : {1} s | ML : {2} s" -f (Nombre $etlS 1), (Nombre $chargementS 1), (Nombre $mlS 1))
Write-Host ("  Requete : SQL {0} ms | API (hors SQL) {1} ms | frontend {2} ms" -f (Nombre $dwhMs 1), (Nombre $apiMs 1), (Nombre $frontMs 1))
Write-Host ("  Capacite du dwh : {0} req/s -> taux normal {1}, pic +{2}" -f (Nombre $capacite 1), (Nombre $tauxNormal 1), (Nombre $tauxPic 1))
Write-Host ""
Write-Host "Fichier ecrit : $fichier"
Write-Host "Etape suivante : cd cloudsim-pipeline ; .\lancer.bat"
