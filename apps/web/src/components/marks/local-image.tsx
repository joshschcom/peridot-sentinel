"use client";

import { useState, type ReactNode } from "react";

export function LocalImage({
  src,
  size,
  lightBacking,
  children,
}: {
  src: string;
  size: number;
  lightBacking: boolean;
  children: ReactNode;
}) {
  const [unavailable, setUnavailable] = useState(false);
  if (unavailable) return children;

  return (
    <img
      alt=""
      src={src}
      width={size}
      height={size}
      className="block h-full w-full object-contain"
      style={
        lightBacking ? { backgroundColor: "light-dark(var(--surface), var(--inverse))", padding: "8%" } : undefined
      }
      decoding="async"
      draggable={false}
      onError={() => setUnavailable(true)}
      ref={(image) => {
        // A server-rendered image may have failed before hydration attached onError.
        if (image?.complete && image.naturalWidth === 0) setUnavailable(true);
      }}
    />
  );
}
