import { redirect } from "next/navigation";

export default function AnalyticsPage() {
  redirect("/tracking?section=analytics");
}
