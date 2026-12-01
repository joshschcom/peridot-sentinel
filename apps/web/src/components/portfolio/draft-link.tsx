"use client";
import { useEffect, useState } from "react";
import { ButtonLink } from "@/components/ui/core";
import { readDeviceDraft, readDeviceStep } from "@/lib/portfolio/device-draft";
import { useEnvironment } from "@/hooks/use-environment";
import { isStepId } from "./model";

export function PortfolioDraftLink({ existing = false }: { existing?: boolean }) {
  const { env } = useEnvironment();
  const [step, setStep] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const draft = readDeviceDraft(localStorage, env);
        const previous = readDeviceStep(localStorage, env);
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
  }, [env]);
  return <ButtonLink href={step ? `/portfolio/create?step=${step}` : "/portfolio/create"} size={existing ? "sm" : "lg"} variant={existing ? "ghost" : "primary"} data-testid="portfolio-create">{step ? "Resume portfolio draft" : existing ? "New portfolio" : "Create your portfolio"}</ButtonLink>;
}
