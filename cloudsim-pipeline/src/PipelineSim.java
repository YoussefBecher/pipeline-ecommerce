import java.io.PrintWriter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Collections;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

import org.cloudbus.cloudsim.Cloudlet;
import org.cloudbus.cloudsim.CloudletScheduler;
import org.cloudbus.cloudsim.CloudletSchedulerSpaceShared;
import org.cloudbus.cloudsim.CloudletSchedulerTimeShared;
import org.cloudbus.cloudsim.Datacenter;
import org.cloudbus.cloudsim.DatacenterCharacteristics;
import org.cloudbus.cloudsim.Host;
import org.cloudbus.cloudsim.Log;
import org.cloudbus.cloudsim.Pe;
import org.cloudbus.cloudsim.Storage;
import org.cloudbus.cloudsim.UtilizationModel;
import org.cloudbus.cloudsim.UtilizationModelFull;
import org.cloudbus.cloudsim.Vm;
import org.cloudbus.cloudsim.VmSchedulerTimeSharedOverSubscription;
import org.cloudbus.cloudsim.core.CloudSim;
import org.cloudbus.cloudsim.provisioners.BwProvisionerSimple;
import org.cloudbus.cloudsim.provisioners.PeProvisionerSimple;
import org.cloudbus.cloudsim.provisioners.RamProvisionerSimple;

/**
 * Simulation CloudSim 3.0.3 du pipeline conteneurise (Docker Compose) :
 *
 *   Service Docker  ->  VM CloudSim        Tache / requete  ->  Cloudlet
 *
 * Les durees (en millions d'instructions, MI) sont des hypotheses d'ordre de
 * grandeur a recalibrer avec des mesures reelles (docker stats / temps des
 * conteneurs). Voir le README.
 */
public class PipelineSim {

    // ---------------- Infrastructure ----------------
    static final int MIPS_PAR_COEUR = 1000;
    static final int COEURS_PAR_HOTE = 8;
    static final int RAM_HOTE = 32768;       // Mo
    static final long BW_HOTE = 10000;       // Mbit/s
    static final long STOCKAGE_HOTE = 1000000;

    // Services : nom, coeurs, RAM (Mo) -- l'identifiant de VM est la position dans ce tableau
    static final String[] SERVICES = {"dwh", "etl", "ml-train", "api", "frontend", "dashboard"};
    static final int[] COEURS_PAR_DEFAUT = {4, 2, 2, 2, 1, 1};
    static final int[] RAM = {8192, 2048, 4096, 1024, 512, 1024};
    static final int REPETITIONS = 5;           // graines 42, 43, ... : on moyenne les resultats
    static final int DWH = 0, ETL = 1, ML = 2, API = 3, FRONT = 4, DASH = 5;

    // ---------------- Charge de travail ----------------
    static final double DUREE_S = 300;          // fenetre d'arrivee des requetes
    static final double PIC_DEBUT = 100, PIC_FIN = 160;
    static final double SEUIL_SLA_S = 1.0;      // une requete est "satisfaite" si elle dure <= 1 s

    // ---- Parametres calibrables : valeurs par defaut = hypotheses d'ordre de grandeur.
    // Ils sont remplaces par les mesures de calibration.properties s'il existe (voir mesurer.ps1).
    // Durees de traitement en secondes sur UN coeur (1 s = 1000 MI) ; requetes en millisecondes.
    static double etlS = 90;            // lecture CSV + transformation (service etl)
    static double chargementS = 100;    // ecriture dans PostgreSQL (service dwh)
    static double mlS = 80;             // entrainement des modeles (service ml-train)
    static double frontMs = 20;         // service d'une requete : frontend (nginx)
    static double apiMs = 100;          //                         api (FastAPI)
    static double dwhMs = 200;          //                         requete SQL sur le dwh
    static double dashS = 1.5;          // rafraichissement Streamlit : calcul du dashboard
    static double dwhDashS = 4.0;       //                              requetes SQL du dashboard
    static double tauxNormal = 3.0;     // requetes API par seconde
    static double tauxPic = 15.0;       // requetes/s supplementaires pendant le pic
    static double periodeDashboard = 10;
    static String sourceCalibration = "valeurs par defaut (hypotheses)";

    static long mi(double secondes) {
        return Math.max(1, Math.round(secondes * MIPS_PAR_COEUR));
    }

    static void chargerCalibration(String fichier) throws java.io.IOException {
        java.io.File f = new java.io.File(fichier);
        if (!f.exists()) {
            return;
        }
        java.util.Properties p = new java.util.Properties();
        java.io.FileInputStream in = new java.io.FileInputStream(f);
        try {
            p.load(in);
        } finally {
            in.close();
        }
        etlS = lire(p, "etl_s", etlS);
        chargementS = lire(p, "chargement_s", chargementS);
        mlS = lire(p, "ml_s", mlS);
        frontMs = lire(p, "front_ms", frontMs);
        apiMs = lire(p, "api_ms", apiMs);
        dwhMs = lire(p, "dwh_ms", dwhMs);
        dashS = lire(p, "dashboard_s", dashS);
        dwhDashS = lire(p, "dwh_dashboard_s", dwhDashS);
        tauxNormal = lire(p, "taux_normal", tauxNormal);
        tauxPic = lire(p, "taux_pic", tauxPic);
        periodeDashboard = lire(p, "periode_dashboard_s", periodeDashboard);
        sourceCalibration = "fichier " + fichier;
    }

    static double lire(java.util.Properties p, String cle, double defaut) {
        String v = p.getProperty(cle);
        return v == null || v.trim().isEmpty() ? defaut : Double.parseDouble(v.trim().replace(',', '.'));
    }

    enum Ordonnancement { TIME_SHARED, SPACE_SHARED }

    static class Scenario {
        final String experience;
        final String nom;
        final boolean pic;
        final Ordonnancement ordo;
        final PlacementPolicy.Mode placement;
        final int hotes;
        final int coeursDwh;
        final int coeursApi;

        Scenario(String experience, String nom, boolean pic, Ordonnancement ordo,
                 PlacementPolicy.Mode placement, int hotes, int coeursDwh, int coeursApi) {
            this.experience = experience;
            this.coeursDwh = coeursDwh;
            this.coeursApi = coeursApi;
            this.nom = nom;
            this.pic = pic;
            this.ordo = ordo;
            this.placement = placement;
            this.hotes = hotes;
        }
    }

    /** Un groupe = les cloudlets d'une meme requete (ou d'une meme tache batch). */
    static class Groupe {
        final String type; // REQUETE, DASHBOARD, ETL, ML
        final List<Cloudlet> cloudlets = new ArrayList<Cloudlet>();

        Groupe(String type) {
            this.type = type;
        }
    }

    static int prochainId = 0;

    static Cloudlet cloudlet(int brokerId, int vmId, long mi) {
        UtilizationModel plein = new UtilizationModelFull();
        Cloudlet c = new Cloudlet(prochainId++, mi, 1, 300, 300, plein, plein, plein);
        c.setUserId(brokerId);
        c.setVmId(vmId);
        return c;
    }

    static void ajouter(RequestBroker b, Groupe g, int vmId, long mi, double arrivee) {
        Cloudlet c = cloudlet(b.getId(), vmId, mi);
        g.cloudlets.add(c);
        b.planifier(c, arrivee);
    }

    static Datacenter creerDatacenter(Scenario s) throws Exception {
        List<Host> hotes = new ArrayList<Host>();
        for (int h = 0; h < s.hotes; h++) {
            List<Pe> coeurs = new ArrayList<Pe>();
            for (int p = 0; p < COEURS_PAR_HOTE; p++) {
                coeurs.add(new Pe(p, new PeProvisionerSimple(MIPS_PAR_COEUR)));
            }
            hotes.add(new Host(h, new RamProvisionerSimple(RAM_HOTE), new BwProvisionerSimple(BW_HOTE),
                    STOCKAGE_HOTE, coeurs, new VmSchedulerTimeSharedOverSubscription(coeurs)));
        }
        DatacenterCharacteristics car = new DatacenterCharacteristics("x86", "Linux", "Xen", hotes,
                1.0, 0.03, 0.05, 0.001, 0.0);
        PlacementPolicy politique = new PlacementPolicy(hotes, s.placement);
        return new Datacenter("DC", car, politique, new LinkedList<Storage>(), 0);
    }

    static double[] chargeAleatoire(Random alea, double taux, double debut, double fin) {
        List<Double> t = new ArrayList<Double>();
        double instant = debut;
        while (true) {
            instant += -Math.log(1 - alea.nextDouble()) / taux; // loi exponentielle (processus de Poisson)
            if (instant >= fin) {
                break;
            }
            t.add(instant);
        }
        double[] r = new double[t.size()];
        for (int i = 0; i < r.length; i++) {
            r[i] = t.get(i);
        }
        return r;
    }

    static double percentile(List<Double> triees, double p) {
        if (triees.isEmpty()) {
            return Double.NaN;
        }
        int idx = (int) Math.ceil(p * triees.size()) - 1;
        return triees.get(Math.max(0, Math.min(idx, triees.size() - 1)));
    }

    static double[] executer(Scenario s, long graine) throws Exception {
        prochainId = 0;
        CloudSim.init(1, Calendar.getInstance(), false);
        Datacenter dc = creerDatacenter(s);
        RequestBroker broker = new RequestBroker("Broker");
        PlacementPolicy politique = (PlacementPolicy) dc.getVmAllocationPolicy();

        // Un service = une VM
        List<Vm> vms = new ArrayList<Vm>();
        int[] coeurs = COEURS_PAR_DEFAUT.clone();
        coeurs[DWH] = s.coeursDwh;
        coeurs[API] = s.coeursApi;
        for (int i = 0; i < SERVICES.length; i++) {
            CloudletScheduler ordo = s.ordo == Ordonnancement.TIME_SHARED
                    ? new CloudletSchedulerTimeShared() : new CloudletSchedulerSpaceShared();
            vms.add(new Vm(i, broker.getId(), MIPS_PAR_COEUR, coeurs[i], RAM[i], 1000, 10000, "Docker", ordo));
        }
        broker.submitVmList(vms);

        // Charge de travail (graine fixe : tous les scenarios recoivent la meme charge de base)
        Random alea = new Random(graine);
        List<Groupe> groupes = new ArrayList<Groupe>();

        Groupe etl = new Groupe("ETL");
        ajouter(broker, etl, ETL, mi(etlS), 0);
        ajouter(broker, etl, DWH, mi(chargementS), etlS);
        groupes.add(etl);

        Groupe ml = new Groupe("ML");
        ajouter(broker, ml, ML, mi(mlS), etlS + chargementS);
        groupes.add(ml);

        List<Double> arrivees = new ArrayList<Double>();
        for (double t : chargeAleatoire(alea, tauxNormal, 0, DUREE_S)) {
            arrivees.add(t);
        }
        if (s.pic) {
            for (double t : chargeAleatoire(alea, tauxPic, PIC_DEBUT, PIC_FIN)) {
                arrivees.add(t);
            }
        }
        Collections.sort(arrivees);
        for (double t : arrivees) {
            double facteur = 0.5 + alea.nextDouble(); // les requetes n'ont pas toutes le meme cout
            Groupe g = new Groupe("REQUETE");
            ajouter(broker, g, FRONT, mi(frontMs / 1000.0 * facteur), t);
            ajouter(broker, g, API, mi(apiMs / 1000.0 * facteur), t);
            ajouter(broker, g, DWH, mi(dwhMs / 1000.0 * facteur), t);
            groupes.add(g);
        }
        for (double t = periodeDashboard; t < DUREE_S; t += periodeDashboard) {
            Groupe g = new Groupe("DASHBOARD");
            ajouter(broker, g, DASH, mi(dashS), t);
            ajouter(broker, g, DWH, mi(dwhDashS), t);
            groupes.add(g);
        }

        // Tache factice (hors metriques) apres la derniere arrivee : CloudSim ne met a jour l'avancement
        // des taches qu'a intervalles >= 0,1 s ; sans elle, les toutes dernieres requetes (de l'ordre de la
        // milliseconde) pourraient rester "en cours" quand la simulation s'arrete.
        broker.planifier(cloudlet(broker.getId(), FRONT, mi(1)), DUREE_S + 5);

        Log.disable();
        CloudSim.startSimulation();
        CloudSim.stopSimulation();

        // ---------------- Metriques ----------------
        double fin = 0, cout = 0, miExecutes = 0;
        int perdues = 0;
        List<Double> reponses = new ArrayList<Double>();
        List<Double> reponsesDash = new ArrayList<Double>();
        double finEtl = Double.NaN, dureeMl = Double.NaN;

        for (Groupe g : groupes) {
            double arrivee = Double.MAX_VALUE, finGroupe = 0;
            boolean ok = true;
            for (Cloudlet c : g.cloudlets) {
                if (c.getCloudletStatus() != Cloudlet.SUCCESS) {
                    ok = false;
                    perdues++;
                    continue;
                }
                arrivee = Math.min(arrivee, broker.getArrivee(c.getCloudletId()));
                finGroupe = Math.max(finGroupe, c.getFinishTime());
                cout += c.getCostPerSec() * c.getActualCPUTime();
                miExecutes += c.getCloudletTotalLength();
            }
            if (!ok) {
                continue;
            }
            fin = Math.max(fin, finGroupe);
            double duree = finGroupe - arrivee;
            if (g.type.equals("REQUETE")) {
                reponses.add(duree);
            } else if (g.type.equals("DASHBOARD")) {
                reponsesDash.add(duree);
            } else if (g.type.equals("ETL")) {
                finEtl = finGroupe;
            } else if (g.type.equals("ML")) {
                dureeMl = duree;
            }
        }
        Collections.sort(reponses);
        Collections.sort(reponsesDash);
        double somme = 0;
        int satisfaites = 0;
        for (double r : reponses) {
            somme += r;
            if (r <= SEUIL_SLA_S) {
                satisfaites++;
            }
        }
        int hotesUtilises = politique.getNombreHotesUtilises();
        double capacite = hotesUtilises * COEURS_PAR_HOTE * MIPS_PAR_COEUR * fin;
        double utilisation = capacite > 0 ? 100.0 * miExecutes / capacite : 0;
        double sommeDash = 0;
        for (double r : reponsesDash) {
            sommeDash += r;
        }

        double heuresHote = hotesUtilises * fin / 3600.0;
        return new double[] {hotesUtilises, reponses.size(),
            reponses.isEmpty() ? Double.NaN : somme / reponses.size(),
            percentile(reponses, 0.95),
            reponses.isEmpty() ? 0 : 100.0 * satisfaites / reponses.size(),
            reponsesDash.isEmpty() ? Double.NaN : sommeDash / reponsesDash.size(),
            finEtl, dureeMl, fin, utilisation, cout, heuresHote, perdues};
    }

    static double moyenne(List<double[]> essais, int k) {
        double t = 0;
        for (double[] e : essais) {
            t += e[k];
        }
        return t / essais.size();
    }

    static double ecartType(List<double[]> essais, int k) {
        double m = moyenne(essais, k), t = 0;
        for (double[] e : essais) {
            t += (e[k] - m) * (e[k] - m);
        }
        return Math.sqrt(t / essais.size());
    }

    static final String[] COLONNES = {"experience", "scenario", "charge", "ordonnancement", "placement",
        "hotes", "coeurs_dwh", "coeurs_api", "hotes_utilises", "requetes", "api_moy_s", "api_moy_ecart_type", "api_p95_s",
        "sla_pct", "dashboard_moy_s", "etl_fin_s", "ml_duree_s", "makespan_s", "cpu_pct", "cout",
        "heures_hote", "cloudlets_perdus"};

    public static void main(String[] args) throws Exception {
        String sortie = args.length > 0 ? args[0] : "resultats/resultats_cloudsim.csv";
        chargerCalibration(args.length > 1 ? args[1] : "calibration.properties");
        System.out.println("Calibration : " + sourceCalibration);
        System.out.printf("  etl %.1f s | chargement %.1f s | ml %.1f s | requete : front %.0f ms, api %.0f ms, dwh %.0f ms | %.1f req/s (+%.1f en pic)%n",
                etlS, chargementS, mlS, frontMs, apiMs, dwhMs, tauxNormal, tauxPic);
        PlacementPolicy.Mode REP = PlacementPolicy.Mode.REPARTITION, REG = PlacementPolicy.Mode.REGROUPEMENT;
        Ordonnancement TS = Ordonnancement.TIME_SHARED, SS = Ordonnancement.SPACE_SHARED;

        List<Scenario> scenarios = Arrays.asList(
            // A. Charge normale / pic de charge
            new Scenario("A", "A1 charge normale", false, TS, REP, 2, 4, 2),
            new Scenario("A", "A2 pic de charge", true, TS, REP, 2, 4, 2),
            // B. Politique d'ordonnancement des taches dans chaque VM (sous pic)
            new Scenario("B", "B1 TimeShared", true, TS, REP, 2, 4, 2),
            new Scenario("B", "B2 SpaceShared", true, SS, REP, 2, 4, 2),
            // C. Politique de placement des VM (4 hotes disponibles, sous pic)
            new Scenario("C", "C1 repartition", true, TS, REP, 4, 4, 2),
            new Scenario("C", "C2 regroupement", true, TS, REG, 4, 4, 2),
            // D. Passage a l'echelle : 1, 2, 4 hotes (sous pic)
            new Scenario("D", "D1 1 hote", true, TS, REP, 1, 4, 2),
            new Scenario("D", "D2 2 hotes", true, TS, REP, 2, 4, 2),
            new Scenario("D", "D3 4 hotes", true, TS, REP, 4, 4, 2),
            // E. Renforcer le goulot d'etranglement : le service dwh passe de 4 a 8 coeurs
            new Scenario("E", "E1 dwh 8 coeurs, 2 hotes", true, TS, REP, 2, 8, 2),
            new Scenario("E", "E2 dwh 8 coeurs, 4 hotes", true, TS, REP, 4, 8, 2),
            // F. Le goulot s'est-il deplace ? On renforce aussi le service api (2 -> 4 coeurs)
            new Scenario("F", "F1 api 4 coeurs, 2 hotes", true, TS, REP, 2, 4, 4),
            new Scenario("F", "F2 dwh 8 + api 4 coeurs, 4 hotes", true, TS, REP, 4, 8, 4)
        );

        Locale fr = Locale.FRANCE;
        PrintWriter csv = new PrintWriter(sortie, "UTF-8");
        csv.println(String.join(";", COLONNES));
        System.out.println(String.join(" | ", COLONNES));
        for (Scenario s : scenarios) {
            List<double[]> essais = new ArrayList<double[]>();
            for (int r = 0; r < REPETITIONS; r++) {
                essais.add(executer(s, 42 + r));
            }
            String[] ligne = {
                s.experience, s.nom, s.pic ? "pic" : "normale",
                s.ordo == Ordonnancement.TIME_SHARED ? "TimeShared" : "SpaceShared",
                s.placement == PlacementPolicy.Mode.REPARTITION ? "repartition" : "regroupement",
                String.valueOf(s.hotes), String.valueOf(s.coeursDwh), String.valueOf(s.coeursApi),
                String.format(fr, "%.1f", moyenne(essais, 0)),
                String.format(fr, "%.0f", moyenne(essais, 1)),
                String.format(fr, "%.3f", moyenne(essais, 2)),
                String.format(fr, "%.3f", ecartType(essais, 2)),
                String.format(fr, "%.3f", moyenne(essais, 3)),
                String.format(fr, "%.1f", moyenne(essais, 4)),
                String.format(fr, "%.3f", moyenne(essais, 5)),
                String.format(fr, "%.1f", moyenne(essais, 6)),
                String.format(fr, "%.1f", moyenne(essais, 7)),
                String.format(fr, "%.1f", moyenne(essais, 8)),
                String.format(fr, "%.1f", moyenne(essais, 9)),
                String.format(fr, "%.2f", moyenne(essais, 10)),
                String.format(fr, "%.4f", moyenne(essais, 11)),
                String.format(fr, "%.0f", moyenne(essais, 12))
            };
            csv.println(String.join(";", ligne));
            System.out.println(String.join(" | ", ligne));
        }
        csv.close();
        System.out.println("\nResultats (moyenne de " + REPETITIONS + " repetitions) ecrits dans " + sortie);
    }
}
