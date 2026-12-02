"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { boundedRead } from "@/lib/portfolio/read-deadline";
import { unavailable } from "@/lib/maybe";
import { services } from "@/services";
import type { OperationRequest } from "@/services/types";

import { useWallet } from "./use-wallet";

/**
 * Query keys start with the data source, so a fixture result can never be served from cache as chain data,
 * and include the connected address and chain, so nothing read for one wallet is shown to another.
 */
function useKey() {
  const wallet = useWallet();
  const who = wallet.status === "connected" ? `${wallet.address}:${wallet.chainId}` : "nobody";
  return (service: "market" | "account" | "policy" | "activity", ...rest: Array<string | number>) => [service, services[service].source, who, ...rest];
}

export const useMarkets = () => { const key = useKey(); return useQuery({ queryKey: key("market", "list"), queryFn: () => services.market.listMarkets() }); };
export const useMarket = (id: string) => { const key = useKey(); return useQuery({ queryKey: key("market", "one", id), queryFn: () => services.market.getMarket(id) }); };
export const useDirectPosition = (marketId: string) => { const key = useKey(); return useQuery({ queryKey: key("market", "direct-position", marketId), queryFn: () => services.market.getDirectPosition(marketId) }); };
export const useAccounts = () => { const key = useKey(); return useQuery({ queryKey: key("account", "list"), queryFn: () => services.account.listAccounts() }); };

/** The overview can time out independently while other views finish reading permission history. */
export function usePortfolioAccountDetails() {
  const key = useKey();
  const client = useQueryClient();
  return useQuery({
    queryKey: key("account", "portfolio-details"),
    queryFn: ({ signal }) => boundedRead(() => client.fetchQuery({
      queryKey: key("account", "list"),
      queryFn: () => services.account.listAccounts(),
      staleTime: 0,
    }), 35_000, signal).catch(() => unavailable("Account history is unavailable. You can retry the detail read.")),
    retry: false,
  });
}
export const useAccount = (marketId: string) => { const key = useKey(); return useQuery({ queryKey: key("account", "one", marketId), queryFn: () => services.account.getAccount(marketId) }); };
export const useTemplates = () => { const key = useKey(); return useQuery({ queryKey: key("policy", "templates"), queryFn: () => services.policy.listTemplates() }); };
export const useRegisteredPolicies = () => { const key = useKey(); return useQuery({ queryKey: key("policy", "registered"), queryFn: () => services.policy.listRegistered() }); };
export const useActivity = () => { const key = useKey(); return useQuery({ queryKey: key("activity", "list"), queryFn: () => services.activity.list() }); };

export function useOperationPreview(request: OperationRequest | null) {
  const key = useKey();
  return useQuery({
    // bigint is not JSON-serialisable: the amount goes into the key as a decimal string.
    queryKey: key("market", "preview", request?.marketId ?? "", request?.path ?? "", request?.op ?? -1, request?.leg ?? "", request?.amount.toString() ?? ""),
    queryFn: () => services.market.previewOperation(request!),
    enabled: request !== null,
    staleTime: 0,
    retry: false,
    placeholderData: (previous) => previous,
  });
}
