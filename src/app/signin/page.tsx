import { SignIn } from "@clerk/nextjs";
import { currentUser as clerkCurrentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { SignOut } from "../SignOut";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  const user = await currentUser();
  if (user) redirect("/");

  const clerkUser = await clerkCurrentUser();
  const email = clerkUser?.primaryEmailAddress?.emailAddress ?? clerkUser?.emailAddresses[0]?.emailAddress;

  return (
    <main className="narrow">
      <h1>Work From Home Tracker</h1>
      {clerkUser ? (
        <div className="row">
          <p className="soft">
            Your account{email ? ` (${email})` : ""} does not have access to Work From Home Tracker. Ask an admin to add or activate you under Users.
          </p>
          <SignOut />
        </div>
      ) : (
        <SignIn routing="hash" fallbackRedirectUrl="/" />
      )}
    </main>
  );
}
