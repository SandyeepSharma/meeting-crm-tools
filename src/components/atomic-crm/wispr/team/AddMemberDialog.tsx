// Add a team member from the Team section (T21): name, email, role. The admin sets a first
// password, no invitation mail is sent.
import { useQueryClient } from "@tanstack/react-query";
import { useDataProvider, useNotify } from "ra-core";
import { Loader2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import type { SalesFormData } from "../../types";

const field =
  "h-10 rounded-lg border border-border bg-surface px-3 text-[16px] text-ink outline-none focus:border-accent-ink md:h-9 md:text-[13px]";

export const AddMemberDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) => {
  const dataProvider = useDataProvider();
  const queryClient = useQueryClient();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    first_name: "",
    last_name: "",
    email: "",
    role: "member",
    password: "",
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body: SalesFormData = {
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        administrator: form.role === "admin",
        disabled: false,
        no_invite: true,
        role: form.role as SalesFormData["role"],
      };
      await (dataProvider as unknown as { salesCreate: (b: SalesFormData) => Promise<unknown> }).salesCreate(body);
      for (const r of ["sales", "team_stats"]) queryClient.invalidateQueries({ queryKey: [r] });
      notify(`${body.first_name} ${body.last_name} added to the team`, { type: "success" });
      setForm({ first_name: "", last_name: "", email: "", role: "member", password: "" });
      onOpenChange(false);
    } catch (err) {
      notify((err as Error).message, { type: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add team member</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
              First name
              <input required value={form.first_name} onChange={set("first_name")} className={field} />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
              Last name
              <input required value={form.last_name} onChange={set("last_name")} className={field} />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
            Email
            <input required type="email" value={form.email} onChange={set("email")} className={field} />
          </label>
          <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
            Role
            <select value={form.role} onChange={set("role")} className={field}>
              <option value="member">Member</option>
              <option value="admin">Admin</option>
              <option value="viewer">Viewer</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] font-medium text-ink-3">
            First password
            <input required minLength={8} type="text" value={form.password} onChange={set("password")} className={field} />
          </label>
          <DialogFooter>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-ink px-4 text-[13px] font-medium text-page disabled:opacity-60 md:h-9"
            >
              {busy && <Loader2 className="size-4 animate-spin" />} Add member
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
