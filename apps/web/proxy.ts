import type { NextRequest } from "next/server";

import { updateSupabaseSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSupabaseSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/game/rooms/sync|.*\\.(?:svg|png|jpg|jpeg|gif|webp|wav|mp3|ogg|ico)$).*)",
  ],
};
