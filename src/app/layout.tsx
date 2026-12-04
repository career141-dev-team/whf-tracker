import { ClerkProvider } from "@clerk/nextjs";
import { ThemeInit } from "./ThemeInit";
import "./globals.css";

export const metadata = {
  title: "Career141 · TA Track",
  description: "Career141 Work From Home & TA Activity Tracker.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head />
      <body>
        <ThemeInit />
        <ClerkProvider>{children}</ClerkProvider>
      </body>
    </html>
  );
}
