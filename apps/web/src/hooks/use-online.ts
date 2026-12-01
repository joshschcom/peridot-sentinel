"use client";
import {useSyncExternalStore} from "react";
import {browserOnline} from "@/lib/connectivity";

function subscribe(change: () => void) {
  window.addEventListener("offline",change);
  window.addEventListener("online",change);
  return () => {
    window.removeEventListener("offline",change);
    window.removeEventListener("online",change);
  };
}
export function useOnline() {
  return useSyncExternalStore(subscribe,browserOnline,() => true);
}
