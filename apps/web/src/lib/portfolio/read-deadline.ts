/** Ends a portfolio request even when its transport ignores cancellation. */
export async function boundedRead<T>(read: (signal: AbortSignal) => Promise<T>, milliseconds: number, signal?: AbortSignal): Promise<T> {
  const operation = new AbortController();
  const abort = () => operation.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => operation.abort(new Error("The balance read timed out. Try again.")), milliseconds);
  try {
    operation.signal.throwIfAborted();
    return await Promise.race([
      read(operation.signal),
      new Promise<never>((_, reject) => operation.signal.addEventListener("abort", () => reject(operation.signal.reason), { once: true })),
    ]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
