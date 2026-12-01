"use client";
import { useEffect, useState } from "react";
import { ButtonLink } from "@/components/ui/core";
import { DRAFT_STORAGE_KEY, DRAFT_STEP_KEY, readDraft } from "@/lib/portfolio/plan";
import { isStepId, KNOWN_ASSET_IDS } from "./model";

export function PortfolioDraftLink({ existing = false }: { existing?: boolean }) {
  const [step, setStep] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const draft = readDraft(localStorage.getItem(DRAFT_STORAGE_KEY) ?? "", KNOWN_ASSET_IDS);
        const previous = localStorage.getItem(DRAFT_STEP_KEY);
        setStep(draft ? (isStepId(previous) ? previous : "1") : null);
      } catch { setStep(null); }
    };
    read();
    window.addEventListener("pageshow", read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("pageshow", read);
      window.removeEventListener("storage", read);
    };
  }, []);
  return <ButtonLink href={step ? `/portfolio/create?step=${step}` : "/portfolio/create"} size={existing ? "sm" : "lg"} variant={existing ? "ghost" : "primary"} data-testid="portfolio-create">{step ? "Resume portfolio draft" : existing ? "New portfolio" : "Create your portfolio"}</ButtonLink>;
}
