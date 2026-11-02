import { getCurrentUser } from "@/lib/session";
import { Shell } from "../Shell";
import { Disconnect } from "./Disconnect";

export default async function ConnectPage() {
  const user = await getCurrentUser();
  return <Shell user={user} narrow>
    <h1>Connect your browser</h1>
    <p className="soft">Signed in as {user.name} ({user.email}). Open the Work From Home Tracker extension, enter this email, accept the notice and choose Start tracking. It connects through this signed-in tab, so keep it open while you start.</p>
    <Disconnect />
  </Shell>;
}
