"use client";
import { ChangePasswordDialog } from "@/components/layout/change-password-dialog";
export function PasswordChangeClient() {
  return <ChangePasswordDialog required onClose={() => window.location.assign("/login")} />;
}
