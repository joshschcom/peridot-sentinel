import { DRAFT_TEXT_LIMIT, readDraft, serialiseDraft } from "./portfolio/plan.ts";

const FORMAT = "peridot-wallet-draft-v1";
export const MAX_BACKUP_BYTES = 4 * DRAFT_TEXT_LIMIT;
const stepOf = (value: unknown) => typeof value === "string" && /^[1-7]$/.test(value) ? value : "1";

export function draftBackup(text: string, step: string | null, assets: readonly string[]) {
  const draft = readDraft(text, assets);
  if (!draft) return null;
  return JSON.stringify({ format: FORMAT, step: stepOf(step), draft: JSON.parse(serialiseDraft(draft)) });
}

export function parseDraftBackup(text: string, assets: readonly string[]) {
  if (text.length > MAX_BACKUP_BYTES) return null;
  try {
    const data = JSON.parse(text);
    if (data?.format !== FORMAT || !data.draft || data.draft.version !== 1 || typeof data.draft.id !== "string" || !Array.isArray(data.draft.allocations)) return null;
    const draft = readDraft(JSON.stringify(data.draft), assets);
    return draft ? { text: serialiseDraft(draft), name: draft.name, environment: draft.environment, step: stepOf(data.step) } : null;
  } catch { return null; }
}
