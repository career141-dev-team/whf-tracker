import { redirect } from "next/navigation";

export default function LinksPage() {
  redirect("/tracking?section=reports&view=links");
}
