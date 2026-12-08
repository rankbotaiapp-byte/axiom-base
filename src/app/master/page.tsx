import { MasterAdminDashboard } from "@/components/master/MasterAdminDashboard";
import { MasterGateScreen } from "@/components/master/MasterGateScreen";
import { isMasterDeskPageUnlocked } from "@/lib/axiom/master-desk-page.server";

export const preferredRegion = "pdx1";

export default async function MasterPageRoute() {
  const unlocked = await isMasterDeskPageUnlocked();
  if (!unlocked) {
    return <MasterGateScreen />;
  }
  return <MasterAdminDashboard />;
}