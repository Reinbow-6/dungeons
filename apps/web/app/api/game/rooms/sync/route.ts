import { resolveGuestSessionFromRequest } from "@/lib/auth/guest-session";
import { serializeCampaignPayload } from "@/lib/game/operations";
import { getDefaultGameStore } from "@/lib/game/store";
import { jsonWithGuestCookie, serverErrorResponse } from "@/lib/http/errors";
import { hashGuestId } from "@/lib/observability/logger";

export const runtime = "nodejs";

export async function GET(req: Request) {
  let guest;
  try {
    guest = resolveGuestSessionFromRequest(req);
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/sync",
      err,
      publicMessageEs: "Error interno al verificar la sesión.",
      status: 500,
      errorCode: "SESSION_ERROR",
    });
  }

  const url = new URL(req.url);
  const campaignId = url.searchParams.get("campaignId")?.trim() ?? "";
  if (!campaignId) {
    return jsonWithGuestCookie(
      { ok: false, code: "INVALID_INPUT", messageEs: "Falta campaignId." },
      400,
      guest.setCookieHeader,
    );
  }

  const rawSince = url.searchParams.get("sinceVersion");
  const sinceVersion =
    rawSince !== null ? Number.parseInt(rawSince, 10) : Number.NaN;
  const rawSinceSeq = url.searchParams.get("sinceSeq");
  const parsedSinceSeq =
    rawSinceSeq !== null ? Number.parseInt(rawSinceSeq, 10) : Number.NaN;
  const sinceSeq =
    Number.isFinite(parsedSinceSeq) && parsedSinceSeq >= 0
      ? parsedSinceSeq
      : undefined;
  const includePackParam = url.searchParams.get("includePack");
  const includeStatic =
    sinceSeq === undefined ||
    includePackParam === "1" ||
    includePackParam === "true";

  const guestIdHash = hashGuestId(guest.guestId);
  try {
    const store = getDefaultGameStore();
    const syncState = await store.getRoomSyncState(campaignId, guest.guestId);
    if (!syncState) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "Campaña no encontrada o dejaste de pertenecer a la sala.",
        },
        404,
        guest.setCookieHeader,
      );
    }

    if (
      Number.isFinite(sinceVersion) &&
      sinceVersion === syncState.stateVersion
    ) {
      return jsonWithGuestCookie(
        {
          ok: true,
          changed: false,
          stateVersion: syncState.stateVersion,
          dmBusy: syncState.dmBusy,
          dmBusyActorId: syncState.dmBusyActorId,
        },
        200,
        guest.setCookieHeader,
      );
    }

    const loaded = await store.loadCampaign(campaignId, guest.guestId);
    if (!loaded) {
      return jsonWithGuestCookie(
        {
          ok: false,
          code: "CAMPAIGN_NOT_FOUND",
          messageEs: "Campaña no encontrada.",
        },
        404,
        guest.setCookieHeader,
      );
    }

    const isIncremental =
      sinceSeq !== undefined && sinceSeq <= loaded.logHeadSeq;
    const campaign = serializeCampaignPayload(loaded, {
      includeStatic,
      sinceSeq,
    });

    return jsonWithGuestCookie(
      {
        ok: true,
        changed: true,
        incremental: isIncremental,
        stateVersion: loaded.room.stateVersion,
        logHeadSeq: loaded.logHeadSeq,
        dmBusy: loaded.room.dmBusy,
        dmBusyActorId: loaded.room.dmBusyActorId,
        campaign,
      },
      200,
      guest.setCookieHeader,
    );
  } catch (err) {
    return serverErrorResponse({
      route: "/api/game/rooms/sync",
      err,
      publicMessageEs: "Error interno al sincronizar la sala.",
      status: 500,
      errorCode: "ROOM_SYNC_ERROR",
      setCookieHeader: guest.setCookieHeader,
      guestIdHash,
    });
  }
}
