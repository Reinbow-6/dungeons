"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

const AVATAR_COLOR_COUNT = 6;

const AVATAR_TOKEN_STYLES: ReadonlyArray<React.CSSProperties> = [
  {
    color: "var(--avatar-1)",
    borderColor: "color-mix(in oklch, var(--avatar-1) 45%, transparent)",
    backgroundColor: "color-mix(in oklch, var(--avatar-1) 14%, transparent)",
  },
  {
    color: "var(--avatar-2)",
    borderColor: "color-mix(in oklch, var(--avatar-2) 45%, transparent)",
    backgroundColor: "color-mix(in oklch, var(--avatar-2) 14%, transparent)",
  },
  {
    color: "var(--avatar-3)",
    borderColor: "color-mix(in oklch, var(--avatar-3) 45%, transparent)",
    backgroundColor: "color-mix(in oklch, var(--avatar-3) 14%, transparent)",
  },
  {
    color: "var(--avatar-4)",
    borderColor: "color-mix(in oklch, var(--avatar-4) 45%, transparent)",
    backgroundColor: "color-mix(in oklch, var(--avatar-4) 14%, transparent)",
  },
  {
    color: "var(--avatar-5)",
    borderColor: "color-mix(in oklch, var(--avatar-5) 45%, transparent)",
    backgroundColor: "color-mix(in oklch, var(--avatar-5) 14%, transparent)",
  },
  {
    color: "var(--avatar-6)",
    borderColor: "color-mix(in oklch, var(--avatar-6) 45%, transparent)",
    backgroundColor: "color-mix(in oklch, var(--avatar-6) 14%, transparent)",
  },
];

/**
 * Deterministic 0..5 color bucket from an entity id (stable across sessions).
 */
export function getAvatarColorIndex(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % AVATAR_COLOR_COUNT;
}

export function getAvatarInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const firstChar = Array.from(trimmed)[0] ?? "?";
  return firstChar.toLocaleUpperCase("es");
}

const SIZE_CLASSES = {
  xs: "size-5 text-[10px]",
  sm: "size-6 text-[11px]",
  md: "size-8 text-xs",
} as const;

export interface AvatarProps {
  id: string;
  name: string;
  src?: string | null;
  size?: keyof typeof SIZE_CLASSES;
  active?: boolean;
  className?: string;
}

/**
 * Deterministic initial avatar with optional image fallback for PCs and memory NPCs.
 */
export function Avatar({
  id,
  name,
  src,
  size = "sm",
  active = false,
  className,
}: AvatarProps) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const showImage = Boolean(src && src !== failedSrc);
  const colorIdx = getAvatarColorIndex(id || name);
  const initial = getAvatarInitial(name);

  return (
    <span
      aria-hidden="true"
      style={active || showImage ? undefined : AVATAR_TOKEN_STYLES[colorIdx]}
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border font-sans font-semibold select-none",
        SIZE_CLASSES[size],
        active
          ? "border-primary bg-primary text-primary-foreground"
          : showImage
            ? "border-border bg-muted text-foreground"
            : undefined,
        className,
      )}
    >
      {showImage && src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          onError={() => setFailedSrc(src)}
          className="size-full object-cover"
        />
      ) : (
        initial
      )}
    </span>
  );
}
