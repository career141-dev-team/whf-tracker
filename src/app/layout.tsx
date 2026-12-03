import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";

export const metadata = { title: "Work From Home Tracker", description: "Website activity reported by the Career141 browser tracker." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider>{children}</ClerkProvider>
      </body>
    </html>
  );
}
