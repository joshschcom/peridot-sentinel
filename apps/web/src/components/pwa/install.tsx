"use client";
import {createContext, useContext, useEffect, useRef, useState, type ReactNode} from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
  userChoice: Promise<{outcome:"accepted"|"dismissed"}>;
}
const InstallAction = createContext<(() => Promise<void>) | null>(null);

export function InstallProvider({children}:{children:ReactNode}) {
  const prompt = useRef<InstallPrompt | null>(null);
  const [available,setAvailable] = useState(false);
  useEffect(() => {
    const display = window.matchMedia("(display-mode: standalone)");
    const clear = () => { prompt.current = null; setAvailable(false); };
    const installed = () => { if (display.matches) clear(); };
    const offered = (event:Event) => {
      if (display.matches || typeof (event as InstallPrompt).prompt !== "function") return;
      event.preventDefault();
      prompt.current = event as InstallPrompt;
      setAvailable(true);
    };
    window.addEventListener("beforeinstallprompt",offered);
    window.addEventListener("appinstalled",clear);
    display.addEventListener("change",installed);
    if (process.env.NODE_ENV === "production" && window.isSecureContext && "serviceWorker" in navigator) {
      // Registration is an enhancement. Browsing and wallet connections work when it is unavailable.
      void navigator.serviceWorker.register("/sw.js",{scope:"/",updateViaCache:"none"}).catch(() => undefined);
    }
    return () => {
      window.removeEventListener("beforeinstallprompt",offered);
      window.removeEventListener("appinstalled",clear);
      display.removeEventListener("change",installed);
    };
  },[]);
  const install = async () => {
    const event = prompt.current;
    if (!event) return;
    prompt.current = null;
    setAvailable(false);
    try { await event.prompt(); await event.userChoice; }
    catch { /* The browser may have dismissed or consumed its single-use prompt. */ }
  };
  return <InstallAction.Provider value={available ? install : null}>{children}</InstallAction.Provider>;
}
export function InstallButton() {
  const install = useContext(InstallAction);
  if (!install) return null;
  return <button type="button" className="mt-2 flex min-h-11 w-full items-center border-t border-line px-3 text-left text-sm font-medium hover:bg-subtle" onClick={() => void install()}>Install Sentinel</button>;
}
