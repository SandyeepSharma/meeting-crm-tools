// Settings > Account and data: log out, and remove Meeting CRM from this computer (helper step `uninstall`).
import { LogOut, Trash2 } from "lucide-react";
import { useLogout } from "ra-core";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { callAi, isDemoMode } from "../wispr/ai/aiClient";
import { SettingsCard } from "./WisprSettingsSections";

export const REMOVE_WORD = "DELETE";

/** Confirm dialog: the button stays disabled until the word DELETE is typed exactly. */
export const RemoveDialog = ({
  open,
  onOpenChange,
  onConfirm,
  busy = false,
  error = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  busy?: boolean;
  error?: string;
}) => {
  const [typed, setTyped] = useState("");
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setTyped("");
        onOpenChange(o);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove Meeting CRM from this computer?</DialogTitle>
          <DialogDescription>
            This deletes the local database with all meetings, people, notes and transcripts, the background sync and the
            app folder. It cannot be undone. Type {REMOVE_WORD} to confirm.
          </DialogDescription>
        </DialogHeader>
        <Input
          aria-label={`Type ${REMOVE_WORD} to confirm`}
          placeholder={REMOVE_WORD}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
        />
        {error && <p className="text-[12.5px] text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={typed !== REMOVE_WORD || busy} onClick={onConfirm}>
            Remove everything
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export const AccountSection = () => {
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const demo = isDemoMode() || import.meta.env.VITE_IS_DEMO === "true";

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await callAi({ action: "setup_check", step: "uninstall", confirm: REMOVE_WORD });
      if (r.ok) {
        setOpen(false);
        setRemoving(true);
      } else {
        if (/turned off/i.test(r.detail)) setBlocked(true);
        setError(r.detail || "Could not start the removal.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard id="account" title="Account and data" description="Sign out of this browser, or remove the app and its data from this computer.">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[14px] font-medium text-ink">Log out</div>
          <div className="text-[12.5px] text-ink-3">Signs you out here. Your data stays on this computer.</div>
        </div>
        <Button variant="outline" onClick={() => logout()}>
          <LogOut /> Log out
        </Button>
      </div>
      <div className="rounded-[10px] border border-hairline p-4">
        <div className="text-[14px] font-medium text-ink">Remove Meeting CRM from this computer</div>
        <p className="mt-1 text-[12.5px] text-ink-2">
          Deletes the local database (every meeting, person, promise, note and transcript), stops the app and the
          background sync, removes the Claude Code connection and deletes the app folder. Your Claude account and the
          Wispr Flow connector are not touched. Disconnect them yourself in claude.ai under Settings, Connectors.
        </p>
        {removing ? (
          <p className="mt-3 text-[13px] font-medium text-ink">Removing... you can close this tab.</p>
        ) : (
          <div className="mt-3 flex items-center gap-3">
            <Button variant="destructive" disabled={demo || blocked} onClick={() => setOpen(true)}>
              <Trash2 /> Remove from this computer
            </Button>
            {demo && <span className="text-[12.5px] text-ink-3">Not available in the demo</span>}
            {blocked && <span className="text-[12.5px] text-ink-3">Removal is turned off for this install</span>}
          </div>
        )}
      </div>
      <RemoveDialog open={open} onOpenChange={setOpen} onConfirm={remove} busy={busy} error={error} />
    </SettingsCard>
  );
};
