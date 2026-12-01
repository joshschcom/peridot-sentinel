/** A positive browser signal is only a hint. RPC reads and simulation still verify each transaction. */
export function browserOnline() {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}
