import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { PasswordChangeClient } from "./password-change-client";

export default async function PasswordChangePage() {
  const user = await getCurrentUser(true);
  if (!user) redirect("/login");
  if (!user.mustChangePassword) redirect("/dashboard");
  return <main className="min-h-screen bg-surface"><PasswordChangeClient /></main>;
}
