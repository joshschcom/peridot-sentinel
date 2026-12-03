/** Resolve only the fixed operator-configured service origin. Never forward a user-supplied host. */
export function runnerEndpoint(path: "/v1/control" | "/v1/status"): URL | null {
  return fixedEndpoint(process.env.SENTINEL_RUNNER_URL,path);
}

/** Only opt-in aggregate health from the distinct bounded execution runner. */
export function automationHealthEndpoint(): URL | null {
  return fixedEndpoint(process.env.SENTINEL_AUTOMATION_RUNNER_URL,"/v1/health");
}

function fixedEndpoint(configured: string | undefined, path: string): URL | null {
  if (!configured) return null;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === "localhost" || url.hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(url.hostname);
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
        url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return new URL(path, url.origin);
  } catch { return null; }
}

export async function boundedText(stream: ReadableStream<Uint8Array> | null, limit: number): Promise<string> {
  if (!stream) throw new Error("Missing body");
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new RangeError("Body too large"); }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}
