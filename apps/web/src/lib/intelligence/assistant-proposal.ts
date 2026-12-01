import { toDecimalString } from "../amount.ts";
import { budgetAsset, editStrategy, rawFromText, type Strategy } from "../strategy.ts";

export interface ProposalFields { name: string; budget: string; rule: string; duration: string }
export function suggestedLimits(template: Strategy): ProposalFields {
  const debt = template.profile === "debt-protection-v1";
  return {
    name: template.name,
    budget: toDecimalString(BigInt(template.budget.cumulativeRaw), budgetAsset(template).decimals),
    rule: debt ? toDecimalString(BigInt(template.risk.triggerLtvBps), 2) : toDecimalString(BigInt(template.budget.perCallRaw), budgetAsset(template).decimals),
    duration: String(template.expirySeconds),
  };
}
export function reviewProposal(template: Strategy, fields: ProposalFields) {
  const { decimals } = budgetAsset(template);
  const cumulativeRaw = rawFromText(fields.budget, decimals);
  const expirySeconds = Number(fields.duration);
  if (!cumulativeRaw || !/^[1-9]\d{0,6}$/.test(fields.duration) || expirySeconds > 604800) {
    return { ok:false as const, error:"Enter a positive total budget and a duration between 1 second and 7 days." };
  }
  const debt = template.profile === "debt-protection-v1";
  const rule = rawFromText(fields.rule, debt ? 2 : decimals);
  if (!rule || (debt && rule > 10000n)) return {ok:false as const,error:"Enter a valid trigger or per-swap limit."};
  return editStrategy(template, {
    name:fields.name.trim(), cumulativeRaw, expirySeconds,
    ...(debt ? {triggerLtvBps:Number(rule)} : {perCallRaw:rule}),
  });
}
