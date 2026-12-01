"use client";
import { useState } from "react";
import { KNOWN_ASSET_IDS } from "@/components/portfolio/model";
import { Button } from "@/components/ui/core";
import { readDeviceDraft, readDeviceStep, saveDeviceDraft, saveDeviceStep } from "@/lib/portfolio/device-draft";
import { serialiseDraft, readDraft } from "@/lib/portfolio/plan";
import { useEnvironment } from "@/hooks/use-environment";
import { draftBackup, MAX_BACKUP_BYTES, parseDraftBackup } from "@/lib/wallet-draft";

export default function WalletDraftTransfer() {
  const { env } = useEnvironment();
  const [backup, setBackup] = useState<ReturnType<typeof parseDraftBackup>>(null);
  const [message, setMessage] = useState("");
  const download = () => {
    try {
      const current = new URL(window.location.href);
      const step = current.searchParams.get("step") ?? current.searchParams.get("builderStep") ?? readDeviceStep(localStorage, env);
      const draft = readDeviceDraft(localStorage, env);
      const text = draft && draftBackup(serialiseDraft(draft), step, KNOWN_ASSET_IDS);
      if (!text) { setMessage("This browser has no saved portfolio draft."); return; }
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "sentinel-portfolio-draft.json";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage("Open this file from Connect wallet in the wallet browser.");
    } catch { setMessage("This browser could not export its local draft."); }
  };
  const load = async (file?: File) => {
    setBackup(null);
    setMessage("");
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) { setMessage("This file is too large for a portfolio draft."); return; }
    try {
      const draft = parseDraftBackup(await file.text(), KNOWN_ASSET_IDS);
      setBackup(draft);
      if (!draft) setMessage("Choose a Sentinel wallet draft backup.");
    } catch { setMessage("This browser could not read the file."); }
  };
  const restore = () => {
    if (!backup) return;
    try {
      const draft = readDraft(backup.text, KNOWN_ASSET_IDS);
      if (!draft) return;
      saveDeviceDraft(localStorage, draft);
      saveDeviceStep(localStorage, draft.environment, backup.step);
      window.location.assign(`/portfolio/create?step=${backup.step}&env=${backup.environment}`);
    } catch { setMessage("This browser could not save the draft."); }
  };
  return (
    <details className="mt-4 border-t border-line pt-3">
      <summary className="cursor-pointer py-1 text-sm font-medium">Move a portfolio draft</summary>
      <p className="mt-1 text-xs leading-relaxed text-muted">Each browser keeps its own draft. Save the file here, then open it in your wallet browser. It contains your portfolio preferences.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <Button size="sm" variant="secondary" onClick={download}>Save draft file</Button>
        <label className="inline-flex cursor-pointer items-center rounded-full border border-line px-3 py-2 font-medium focus-within:ring">
          Open draft file<input className="sr-only" type="file" accept=".json,application/json" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void load(file); }} />
        </label>
      </div>
      {backup && <div className="mt-3 text-sm"><p>Use “{backup.name}” and replace the saved draft in this browser?</p><Button size="sm" className="mt-2" onClick={restore}>Restore and open step {backup.step}</Button></div>}
      {message && <p role="status" className="mt-2 text-xs text-muted">{message}</p>}
    </details>
  );
}
