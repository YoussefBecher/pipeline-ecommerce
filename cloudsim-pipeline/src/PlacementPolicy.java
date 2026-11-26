import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.cloudbus.cloudsim.Host;
import org.cloudbus.cloudsim.Vm;
import org.cloudbus.cloudsim.VmAllocationPolicy;

/**
 * Deux politiques de placement des VM (= conteneurs/services) sur les hotes.
 *
 *  - REPARTITION  : place chaque VM sur l'hote le moins charge (equilibrage de charge).
 *  - REGROUPEMENT : place chaque VM sur le premier hote ou elle tient (first-fit) ;
 *                   consolide les services sur peu d'hotes (economie d'energie).
 *
 * Dans les deux cas, si aucun hote n'a assez de capacite, la VM est placee sur
 * l'hote le moins charge : l'hote est alors sur-souscrit
 * (VmSchedulerTimeSharedOverSubscription) et les VM se partagent sa puissance.
 */
public class PlacementPolicy extends VmAllocationPolicy {

    public enum Mode { REPARTITION, REGROUPEMENT }

    private final Mode mode;
    private final Map<String, Host> table = new HashMap<String, Host>();
    private final Map<Integer, Double> mipsDemandes = new HashMap<Integer, Double>();
    private final Set<Integer> hotesUtilises = new HashSet<Integer>();

    /** Nombre d'hotes qui ont heberge au moins une VM (conserve apres la fin de la simulation). */
    public int getNombreHotesUtilises() {
        return hotesUtilises.size();
    }

    public PlacementPolicy(List<? extends Host> hotes, Mode mode) {
        super(hotes);
        this.mode = mode;
        for (Host h : hotes) {
            mipsDemandes.put(h.getId(), 0.0);
        }
    }

    private static double mipsVm(Vm vm) {
        return vm.getMips() * vm.getNumberOfPes();
    }

    private boolean tient(Host h, Vm vm) {
        return mipsDemandes.get(h.getId()) + mipsVm(vm) <= h.getTotalMips();
    }

    private Host moinsCharge() {
        Host choisi = null;
        for (Host h : this.<Host>getHostList()) {
            if (choisi == null || mipsDemandes.get(h.getId()) < mipsDemandes.get(choisi.getId())) {
                choisi = h;
            }
        }
        return choisi;
    }

    private Host premierQuiTient(Vm vm) {
        for (Host h : this.<Host>getHostList()) {
            if (tient(h, vm)) {
                return h;
            }
        }
        return null;
    }

    @Override
    public boolean allocateHostForVm(Vm vm) {
        Host cible;
        if (mode == Mode.REGROUPEMENT) {
            cible = premierQuiTient(vm);
            if (cible == null) {
                cible = moinsCharge();
            }
        } else {
            cible = moinsCharge();
        }
        return allocateHostForVm(vm, cible);
    }

    @Override
    public boolean allocateHostForVm(Vm vm, Host host) {
        if (host != null && host.vmCreate(vm)) {
            table.put(vm.getUid(), host);
            hotesUtilises.add(host.getId());
            mipsDemandes.put(host.getId(), mipsDemandes.get(host.getId()) + mipsVm(vm));
            return true;
        }
        return false;
    }

    @Override
    public List<Map<String, Object>> optimizeAllocation(List<? extends Vm> vmList) {
        return null; // pas de migration dans cette simulation
    }

    @Override
    public void deallocateHostForVm(Vm vm) {
        Host host = table.remove(vm.getUid());
        if (host != null) {
            host.vmDestroy(vm);
            mipsDemandes.put(host.getId(), mipsDemandes.get(host.getId()) - mipsVm(vm));
        }
    }

    @Override
    public Host getHost(Vm vm) {
        return table.get(vm.getUid());
    }

    @Override
    public Host getHost(int vmId, int userId) {
        return table.get(Vm.getUid(userId, vmId));
    }
}
