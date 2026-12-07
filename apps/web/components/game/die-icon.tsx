import type { SVGProps } from "react";

import { cn } from "@/lib/utils";

export type DieType = "d4" | "d6" | "d8" | "d10" | "d12" | "d20";

export const DIE_TYPES: readonly DieType[] = [
  "d4",
  "d6",
  "d8",
  "d10",
  "d12",
  "d20",
];

/**
 * Extracts a canonical polyhedral die type from a dice notation string
 * (e.g. "2d6+3" -> "d6", "1d8" -> "d8"), defaulting to "d20".
 */
export function parseDieType(expression?: string | null): DieType {
  if (!expression) return "d20";
  const match = /(?:^|[^a-z])\d*d(4|6|8|10|12|20)\b/i.exec(expression);
  if (!match) return "d20";
  return `d${match[1]}` as DieType;
}

interface DieShape {
  outline: string;
  facets: string;
}

const DIE_SHAPES: Record<DieType, DieShape> = {
  d4: {
    outline: "M12 2.5L21 19.5H3Z",
    facets: "M12 2.5L14.8 19.5",
  },
  d6: {
    outline: "M12 2.5L20.2 7.25V16.75L12 21.5L3.8 16.75V7.25Z",
    facets: "M12 12V21.5M12 12L3.8 7.25M12 12L20.2 7.25",
  },
  d8: {
    outline: "M12 2L20.5 12L12 22L3.5 12Z",
    facets: "M12 2L18 14.5H6ZM3.5 12L6 14.5L12 22L18 14.5L20.5 12",
  },
  d10: {
    outline: "M12 2L21 11.5L12 22L3 11.5Z",
    facets: "M12 2L16.5 12.5L12 16.5L7.5 12.5ZM3 11.5L7.5 12.5M21 11.5L16.5 12.5M12 16.5V22",
  },
  d12: {
    outline:
      "M12 2.2L17.8 4.1L21.3 9V15L17.8 19.9L12 21.8L6.2 19.9L2.7 15V9L6.2 4.1Z",
    facets:
      "M12 7L16.8 10.5L14.9 16H9.1L7.2 10.5ZM12 2.2V7M21.3 9L16.8 10.5M17.8 19.9L14.9 16M6.2 19.9L9.1 16M2.7 9L7.2 10.5",
  },
  d20: {
    outline: "M12 2.2L20.5 7.1V16.9L12 21.8L3.5 16.9V7.1Z",
    facets:
      "M12 6.6L16.7 14.7H7.3ZM12 2.2V6.6M20.5 7.1L12 6.6L3.5 7.1M20.5 7.1L16.7 14.7L20.5 16.9M16.7 14.7L12 21.8L7.3 14.7M3.5 16.9L7.3 14.7L3.5 7.1",
  },
};

export interface DieIconProps extends SVGProps<SVGSVGElement> {
  die: DieType;
}

/**
 * Icono SVG geométrico minimalista para dados poliédricos (d4–d20).
 */
export function DieIcon({ die, className, ...props }: DieIconProps) {
  const shape = DIE_SHAPES[die];
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={cn("size-4 shrink-0", className)}
      {...props}
    >
      <path d={shape.outline} />
      <path d={shape.facets} strokeOpacity={0.65} />
    </svg>
  );
}
