import type { SVGProps } from "react";

import { cn } from "@/lib/utils";

export type ClassId =
  | "barbarian"
  | "bard"
  | "cleric"
  | "druid"
  | "fighter"
  | "monk"
  | "paladin"
  | "ranger"
  | "rogue"
  | "sorcerer"
  | "warlock"
  | "wizard";

export const CLASS_IDS: readonly ClassId[] = [
  "barbarian",
  "bard",
  "cleric",
  "druid",
  "fighter",
  "monk",
  "paladin",
  "ranger",
  "rogue",
  "sorcerer",
  "warlock",
  "wizard",
];

interface ClassPaths {
  primary: string;
  secondary?: string;
}

const CLASS_PATHS: Record<ClassId, ClassPaths> = {
  barbarian: {
    primary: "M12 2.5V21.5M12 5L19.5 3.5V11L12 9.5M12 5L4.5 3.5V11L12 9.5",
  },
  bard: {
    primary: "M6 4H18M6 4V16L12 20L18 16V4",
    secondary: "M9.5 4V17.5M12 4V19.5M14.5 4V17.5",
  },
  cleric: {
    primary: "M12 3V21M6 9H18",
    secondary: "M12 5.5L15.5 9L12 12.5L8.5 9Z",
  },
  druid: {
    primary: "M12 3L18 9V15.5L12 20.5L6 15.5V9Z",
    secondary: "M12 5V21.5M12 10.5L15.5 8.5M12 14L8.5 12",
  },
  fighter: {
    primary: "M12 2.5L14 6.5V15.5H10V6.5ZM6.5 15.5H17.5M12 15.5V21.5",
    secondary: "M10 21.5H14",
  },
  monk: {
    primary: "M12 3L19.5 7.5V16.5L12 21L4.5 16.5V7.5Z",
    secondary: "M12 3L9 12H15L12 21",
  },
  paladin: {
    primary: "M12 2.5L20 6V14L12 21.5L4 14V6Z",
    secondary: "M12 5.5V18M8.5 10H15.5",
  },
  ranger: {
    primary: "M5.5 18.5L18.5 5.5M14 5.5H18.5V10",
    secondary: "M6.5 6.5L11 4.5L16.5 7.5L19.5 13L17.5 17.5L6.5 6.5Z",
  },
  rogue: {
    primary: "M5 19L19 5M15.5 5H19V8.5M19 19L5 5M8.5 5H5V8.5",
    secondary: "M7 14L10 17M17 14L14 17",
  },
  sorcerer: {
    primary:
      "M12 2.5L17 9.5L15.5 12L18.5 15L12 21.5L5.5 15L8.5 12L7 9.5Z",
    secondary: "M12 9L14.5 13.5L12 17L9.5 13.5Z",
  },
  warlock: {
    primary: "M3.5 5.5H20.5L12 20.5Z",
    secondary: "M8 10.5L12 8L16 10.5L12 13ZM12 9.8V11.2",
  },
  wizard: {
    primary: "M12 2.5L17.5 15.5H6.5ZM3.5 15.5H20.5L18.5 18.5H5.5Z",
    secondary: "M12 8.5V12.5M10 10.5H14",
  },
};

export interface ClassIconProps extends SVGProps<SVGSVGElement> {
  classId: ClassId;
}

/**
 * Icono SVG geométrico minimalista para cada una de las 12 clases de D&D 5e.
 */
export function ClassIcon({ classId, className, ...props }: ClassIconProps) {
  const paths = CLASS_PATHS[classId];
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
      <path d={paths.primary} />
      {paths.secondary && <path d={paths.secondary} strokeOpacity={0.65} />}
    </svg>
  );
}
