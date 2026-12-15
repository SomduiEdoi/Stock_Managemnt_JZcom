"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { localPasswordSchema } from "@/lib/user-account-schema";

export function ResetPasswordDialog({ user, onClose }: { user: { id: string; name: string }; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-labelledby="reset-password-title" onCancel={(event) => { if (pending) event.preventDefault(); else onClose(); }} className="m-auto w-[calc(100%_-_2rem)] max-w-md rounded-md border border-border bg-white p-5 text-navy shadow-xl backdrop:bg-black/35">
    <div className="mb-5 flex items-center justify-between gap-3"><h2 id="reset-password-title" className="text-xl font-bold">Set / Reset Password</h2><button type="button" title="Close" aria-label="Close" disabled={pending} onClick={onClose} className="p-2 hover:bg-surface"><X size={18} /></button></div>
    <p className="mb-4 break-words text-sm font-semibold">{user.name}</p>
    {saved ? <><p role="status" className="text-sm text-status-ready">Password reset. Password change is required at next sign-in.</p><button className="mt-5 rounded-md bg-navy px-4 py-2 text-sm font-bold text-white" onClick={() => { onClose(); router.refresh(); }}>Done</button></> : <form className="space-y-4" onSubmit={async (event) => {
      event.preventDefault();
      const parsed = localPasswordSchema.safeParse(password);
      if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
      if (password !== confirmation) { setError("Passwords do not match."); return; }
      setPending(true); setError("");
      try {
        const response = await fetch(`/api/users/${user.id}/password`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ newPassword: password, confirmPassword: confirmation }) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) { setError(body.issues?.fieldErrors?.newPassword?.[0] ?? body.message ?? "Unable to reset password."); return; }
        setPassword(""); setConfirmation(""); setSaved(true);
      } catch { setError("Unable to connect. Please try again."); }
      finally { setPending(false); }
    }}>
      <fieldset disabled={pending} className="space-y-4">
        <label className="block text-sm font-bold">New Password<input autoFocus required autoComplete="new-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 h-11 w-full rounded-md border border-border px-3 font-normal" /></label>
        <label className="block text-sm font-bold">Confirm Password<input required autoComplete="new-password" type="password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} className="mt-2 h-11 w-full rounded-md border border-border px-3 font-normal" /></label>
      </fieldset>
      {error ? <p role="alert" className="text-sm text-status-fail">{error}</p> : null}
      <div className="flex justify-end gap-3"><button type="button" disabled={pending} onClick={onClose} className="rounded-md border border-border px-4 py-2 text-sm font-bold">Cancel</button><button disabled={pending} className="rounded-md bg-navy px-4 py-2 text-sm font-bold text-white">{pending ? "Saving..." : "Reset Password"}</button></div>
    </form>}
  </dialog>;
}
