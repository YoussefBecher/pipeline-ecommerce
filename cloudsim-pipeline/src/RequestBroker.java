import java.util.HashMap;
import java.util.Map;

import org.cloudbus.cloudsim.Cloudlet;
import org.cloudbus.cloudsim.DatacenterBroker;
import org.cloudbus.cloudsim.core.CloudSimTags;
import org.cloudbus.cloudsim.core.SimEvent;

/**
 * Courtier qui soumet chaque cloudlet a sa date d'arrivee.
 *
 * Dans CloudSim 3.0.3, le DatacenterBroker standard soumet tous les cloudlets
 * a t = 0. Pour simuler un flux de requetes qui arrivent au fil du temps,
 * on planifie un evenement ARRIVEE par cloudlet puis on l'envoie au datacenter.
 *
 * Astuce : on compte tous les cloudlets comme "soumis" des le depart
 * (cloudletsSubmitted) pour que le courtier ne se termine pas
 * des que les premiers cloudlets sont finis.
 */
public class RequestBroker extends DatacenterBroker {

    public static final int ARRIVEE = 90001;

    /** cloudlet.getCloudletId() -> date d'arrivee (secondes simulees). */
    private final Map<Integer, Double> arrivees = new HashMap<Integer, Double>();
    private final Map<Integer, Double> delais = new HashMap<Integer, Double>();

    public RequestBroker(String name) throws Exception {
        super(name);
    }

    /** A appeler avant CloudSim.startSimulation() : declare l'arrivee d'un cloudlet. */
    public void planifier(Cloudlet cloudlet, double arrivee) {
        delais.put(cloudlet.getCloudletId(), arrivee);
        getCloudletList().add(cloudlet);
    }

    public double getArrivee(int cloudletId) {
        return arrivees.get(cloudletId);
    }

    @Override
    protected void submitCloudlets() {
        for (Cloudlet c : getCloudletList()) {
            double delai = delais.get(c.getCloudletId());
            schedule(getId(), delai, ARRIVEE, c);
            cloudletsSubmitted++;
        }
        // Le courtier ne doit plus considerer ces cloudlets comme "en attente de VM"
        getCloudletList().clear();
    }

    @Override
    protected void processOtherEvent(SimEvent ev) {
        if (ev.getTag() == ARRIVEE) {
            Cloudlet c = (Cloudlet) ev.getData();
            arrivees.put(c.getCloudletId(), org.cloudbus.cloudsim.core.CloudSim.clock());
            getCloudletSubmittedList().add(c);
            Integer datacenter = getVmsToDatacentersMap().get(c.getVmId());
            if (datacenter == null) {
                // VM non creee : la requete est perdue
                try {
                    c.setCloudletStatus(Cloudlet.FAILED);
                } catch (Exception e) {
                    // statut deja identique : sans importance
                }
                getCloudletReceivedList().add(c);
                cloudletsSubmitted--;
                return;
            }
            sendNow(datacenter, CloudSimTags.CLOUDLET_SUBMIT, c);
        } else {
            super.processOtherEvent(ev);
        }
    }
}
