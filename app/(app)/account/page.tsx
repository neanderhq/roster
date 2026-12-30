import { redirect } from "next/navigation";

/** The address before the profile moved into Settings. Old links still lead there. */
export default function AccountPage() {
  redirect("/settings/profile");
}
