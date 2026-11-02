import { devSignInAllowed } from "@/lib/session";
import { SignInForm } from "./SignInForm";

export default function SignInPage() {
  return <main className="narrow"><h1>Work From Home Tracker</h1>
    {devSignInAllowed() ? <SignInForm /> : <p className="soft">Sign-in is not configured.</p>}
  </main>;
}
