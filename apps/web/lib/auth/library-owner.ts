import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { resolveRequestAccess } from "@/lib/auth/whitelist";

export interface LibraryOwnerResolution {
  guestId: string;
  userId: string | null;
  setCookieHeader: string | null;
}

/**
 * Combina la cookie HMAC de invitado con la sesión autenticada de Supabase (si existe),
 * permitiendo propiedad dual (`ownerUserId` + fallback `ownerGuestId`) para la Biblioteca.
 */
export async function resolveLibraryOwner(
  req: Request,
): Promise<LibraryOwnerResolution> {
  const guest = resolveGuestSessionFromRequest(req);
  const access = await resolveRequestAccess(req);
  return {
    guestId: guest.guestId,
    userId: access.authenticated && access.userId ? access.userId : null,
    setCookieHeader: guest.setCookieHeader,
  };
}
