import type { GameEvent } from "@dungeons/rules";

import type { ToastInput } from "@/components/ui/toaster";
import { describeGameEvent } from "@/lib/game/event-description";

/**
 * Formats a deterministic engine GameEvent into a concise, atmospheric toast.
 */
export function formatGameEventToast(event: GameEvent): ToastInput {
  const described = describeGameEvent(event);
  return {
    title: described.title,
    description: described.detail,
    tone: described.toastTone,
    meta: `#${event.seq}`,
  };
}
