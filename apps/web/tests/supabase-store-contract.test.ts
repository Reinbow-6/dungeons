import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { AGUAS_QUIETAS_PACK, createRng, resolveCheck } from "@dungeons/rules";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";

import {
  DELETE as memoryDeleteRoute,
  PATCH as memoryPatchRoute,
  POST as memoryPostRoute,
} from "@/app/api/game/memory/route";
import { PATCH as messagesPatchRoute } from "@/app/api/game/messages/route";
import { PATCH as modePatchRoute } from "@/app/api/game/mode/route";
import { POST as npcsPostRoute } from "@/app/api/game/npcs/route";
import {
  createGuestSessionToken,
  GUEST_COOKIE_NAME,
} from "@/lib/auth/guest-session";
import { closeDbForTests, getDb } from "@/lib/db/client";
import { gameStateSnapshots } from "@/lib/db/schema";
import { isRemoteRoomActive } from "@/lib/game/permissions";
import { createPresetCharacter } from "@/lib/game/presets";
import {
  getDefaultGameStore,
  StaleSeqError,
  SupabaseGameStore,
} from "@/lib/game/store";

function makeAuthedRequest(
  url: string,
  guestId: string,
  options: { method: string; body: unknown },
): Request {
  const token = createGuestSessionToken(guestId);
  return new Request(url, {
    method: options.method,
    headers: {
      "content-type": "application/json",
      cookie: `${GUEST_COOKIE_NAME}=${encodeURIComponent(token)}`,
    },
    body: JSON.stringify(options.body),
  });
}

function resolveLocalDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL?.trim()) {
    return process.env.DATABASE_URL.trim();
  }
  const envPath = path.join(process.cwd(), ".env.local");
  if (!existsSync(envPath)) {
    return null;
  }
  const raw = readFileSync(envPath, "utf8");
  const match = raw.match(/^DATABASE_URL=(.+)$/m);
  if (!match?.[1]) {
    return null;
  }
  return match[1].trim().replace(/^['"]|['"]$/g, "") || null;
}

const PG_URL = resolveLocalDatabaseUrl();

describe("AUD-05: eliminación de replays redundantes en memory, messages, mode y npcs", () => {
  it("memory, messages y mode no llaman a loadCampaign, y npcs la llama una sola vez", async () => {
    const store = getDefaultGameStore();
    const hostId = randomUUID();
    const created = await store.createCampaign({
      guestId: hostId,
      presetId: "pc_kael",
      mode: "digital",
    });

    const msgId = randomUUID();
    await store.saveMessages(
      created.campaignId,
      created.sessionId,
      [
        {
          id: msgId,
          role: "assistant",
          parts: [{ type: "text", text: "Texto original del DM." }],
        },
      ],
      created.logHeadSeq,
    );

    const loadSpy = vi.spyOn(store, "loadCampaign");
    try {
      // 1. memory POST / PATCH / DELETE -> 0 loadCampaign
      const createRes = await memoryPostRoute(
        makeAuthedRequest("http://localhost/api/game/memory", hostId, {
          method: "POST",
          body: {
            campaignId: created.campaignId,
            category: "milestone",
            content: "Kael cruzó el puente.",
          },
        }),
      );
      expect(createRes.status).toBe(200);
      const createJson = (await createRes.json()) as {
        fact?: { id: string };
      };
      expect(createJson.fact?.id).toBeTruthy();

      const patchMemRes = await memoryPatchRoute(
        makeAuthedRequest("http://localhost/api/game/memory", hostId, {
          method: "PATCH",
          body: {
            campaignId: created.campaignId,
            factId: createJson.fact!.id,
            content: "Kael cruzó el puente intacto.",
          },
        }),
      );
      expect(patchMemRes.status).toBe(200);

      const delMemRes = await memoryDeleteRoute(
        makeAuthedRequest("http://localhost/api/game/memory", hostId, {
          method: "DELETE",
          body: {
            campaignId: created.campaignId,
            factId: createJson.fact!.id,
          },
        }),
      );
      expect(delMemRes.status).toBe(200);

      // 2. messages PATCH -> 0 loadCampaign
      const patchMsgRes = await messagesPatchRoute(
        makeAuthedRequest("http://localhost/api/game/messages", hostId, {
          method: "PATCH",
          body: {
            campaignId: created.campaignId,
            messageId: msgId,
            text: "Texto editado del DM.",
          },
        }),
      );
      expect(patchMsgRes.status).toBe(200);

      // Contrato: `saveMessages` debe persistir el `id` que provee el llamador
      // (InMemoryGameStore lo hace; SupabaseGameStore lo ignoraba y el PATCH
      // de narración terminaba en 404 con la fila generada por la base).
      const patchMsgJson = (await patchMsgRes.json()) as {
        message?: { id: string };
      };
      expect(patchMsgJson.message?.id).toBe(msgId);

      expect(loadSpy).toHaveBeenCalledTimes(0);

      // 3. mode PATCH -> 0 llamadas extra desde la ruta (1 interna en InMemoryGameStore.updateTableMode)
      const patchModeRes = await modePatchRoute(
        makeAuthedRequest("http://localhost/api/game/mode", hostId, {
          method: "PATCH",
          body: {
            campaignId: created.campaignId,
            mode: "hybrid",
          },
        }),
      );
      expect(patchModeRes.status).toBe(200);
      expect(loadSpy).toHaveBeenCalledTimes(1);

      // 4. npcs POST -> exactamente 1 loadCampaign adicional (no 2)
      const npcRes = await npcsPostRoute(
        makeAuthedRequest("http://localhost/api/game/npcs", hostId, {
          method: "POST",
          body: {
            campaignId: created.campaignId,
            name: "Capitana Mireia",
            roleEs: "Guardia del muelle",
            affinity: 1,
          },
        }),
      );
      expect(npcRes.status).toBe(200);
      expect(loadSpy).toHaveBeenCalledTimes(2);
    } finally {
      loadSpy.mockRestore();
    }
  });
});

describe.skipIf(!PG_URL)(
  "AUD-05: contrato SupabaseGameStore contra Postgres real",
  () => {
    afterAll(async () => {
      await closeDbForTests();
    });

    it("cubre creación, snapshots, concurrencia, intro idempotente, memoria, sala y rollback en Postgres", async () => {
      const prevEnvUrl = process.env.DATABASE_URL;
      process.env.DATABASE_URL = PG_URL!;

      const store = new SupabaseGameStore();
      const hostId = randomUUID();
      const peerId = randomUUID();
      const strangerId = randomUUID();
      let createdCampaignId: string | null = null;
      let savedCharId: string | null = null;
      const customPackSlug = `contract-pack-${randomUUID().slice(0, 8)}`;
      const ownerUserId = `user-${randomUUID()}`;

      try {
        // 1. createCampaign (engine v2) + getCampaignAccess + loadCampaign
        const created = await store.createCampaign({
          guestId: hostId,
          party: [{ presetId: "pc_kael" }, { presetId: "pc_brenna" }],
          mode: "digital",
          ruleset: "5e-full",
          engine: "v2",
        });
        createdCampaignId = created.campaignId;
        expect(created.engine).toBe("v2");
        expect(created.state.campaignId).toBe(created.campaignId);

        const hostAccess = await store.getCampaignAccess(
          created.campaignId,
          hostId,
        );
        expect(hostAccess?.isHost).toBe(true);
        expect(hostAccess?.logHeadSeq).toBe(0);
        expect(
          await store.getCampaignAccess(created.campaignId, strangerId),
        ).toBeNull();

        // 2. Concurrent seedOpeningIntro -> strictly 1 message in DB
        await Promise.all([
          store.seedOpeningIntro(created.campaignId, hostId),
          store.seedOpeningIntro(created.campaignId, hostId),
        ]);
        const afterIntro = await store.loadCampaign(created.campaignId, hostId);
        expect(afterIntro?.messages).toHaveLength(1);

        // 3. appendEvent + StaleSeqError + snapshot state updated & reused
        const chk = resolveCheck(
          afterIntro!.state,
          {
            sceneId: afterIntro!.state.sceneId,
            actorId: "pc_kael",
            skill: "perception",
            dc: 10,
          },
          {
            rng: createRng("supabase-contract"),
            createId: () => randomUUID(),
            now: () => new Date().toISOString(),
          },
        );
        if (!chk.ok) throw new Error(chk.messageEs);

        await expect(
          store.appendEvent(
            created.campaignId,
            created.sessionId,
            chk.event,
            chk.nextState,
            999,
          ),
        ).rejects.toBeInstanceOf(StaleSeqError);

        await store.appendEvent(
          created.campaignId,
          created.sessionId,
          chk.event,
          chk.nextState,
          afterIntro!.logHeadSeq,
        );

        const [snapRow] = await getDb()
          .select({
            lastSeq: gameStateSnapshots.lastSeq,
            state: gameStateSnapshots.state,
          })
          .from(gameStateSnapshots)
          .where(eq(gameStateSnapshots.campaignId, created.campaignId))
          .limit(1);
        expect(snapRow?.lastSeq).toBe(1);
        expect(snapRow?.state.lastSeq).toBe(1);

        const afterEvent = await store.loadCampaign(created.campaignId, hostId);
        expect(afterEvent?.logHeadSeq).toBe(1);
        expect(afterEvent?.state.lastSeq).toBe(1);

        // 4. saveMemoryFacts + listMemoryFacts + updateMemoryFact + deleteMemoryFact
        const savedFacts = await store.saveMemoryFacts(
          created.campaignId,
          created.sessionId,
          [
            {
              category: "npc",
              content: "Mireia vigila el embarcadero.",
              importance: 6,
              eventSeq: 1,
              source: "player",
            },
          ],
        );
        expect(savedFacts).toHaveLength(1);
        const factId = savedFacts[0]!.id;

        const listedFacts = await store.listMemoryFacts(
          created.campaignId,
          hostId,
        );
        expect(listedFacts).toHaveLength(1);

        const updatedFact = await store.updateMemoryFact(
          created.campaignId,
          hostId,
          factId,
          { content: "Mireia vigila el embarcadero norte.", importance: 8 },
        );
        expect(updatedFact?.importance).toBe(8);

        expect(
          await store.deleteMemoryFact(created.campaignId, hostId, factId),
        ).toBe(true);
        expect(
          await store.listMemoryFacts(created.campaignId, hostId),
        ).toHaveLength(0);

        // 5. openRoom + joinRoomByCode + claimActor + rollbackCampaign host-only guard
        const openedRoom = await store.openRoom(created.campaignId, hostId);
        expect(openedRoom?.roomCode).toBeTruthy();

        const joined = await store.joinRoomByCode(
          openedRoom!.roomCode!,
          peerId,
          "Viajero",
        );
        expect(joined.ok).toBe(true);

        const peerAccess = await store.getCampaignAccess(
          created.campaignId,
          peerId,
        );
        expect(peerAccess?.isHost).toBe(false);

        const selfReclaimDenied = await store.claimActor(
          created.campaignId,
          peerId,
          "pc_kael",
          { reclaim: true },
        );
        expect(selfReclaimDenied.ok).toBe(false);
        if (!selfReclaimDenied.ok) {
          expect(selfReclaimDenied.code).toBe("FORBIDDEN");
        }

        const peerClaim = await store.claimActor(
          created.campaignId,
          peerId,
          "pc_brenna",
        );
        expect(peerClaim.ok).toBe(true);

        const peerRollback = await store.rollbackCampaign(
          created.campaignId,
          peerId,
          0,
        );
        expect(peerRollback.ok).toBe(false);
        if (!peerRollback.ok) {
          expect(peerRollback.code).toBe("FORBIDDEN");
        }

        const hostRollback = await store.rollbackCampaign(
          created.campaignId,
          hostId,
          0,
        );
        expect(hostRollback.ok).toBe(true);

        // 6. saved_characters + adventure_packs ownerUserId + room_join_requests
        const saved = await store.upsertSavedCharacter(
          { guestId: peerId, userId: ownerUserId },
          { sheet: createPresetCharacter("pc_theron") },
        );
        savedCharId = saved.id;
        const listedByUser = await store.listSavedCharacters({
          guestId: randomUUID(),
          userId: ownerUserId,
        });
        expect(listedByUser.some((c) => c.id === saved.id)).toBe(true);

        const packCopy = {
          ...(afterIntro!.adventurePack!),
          id: customPackSlug,
          titleEs: "Pack Contrato",
        };
        await store.upsertAdventurePack(hostId, packCopy, ownerUserId);
        const packByUser = await store.getAdventurePack(
          customPackSlug,
          randomUUID(),
          ownerUserId,
        );
        expect(packByUser?.titleEs).toBe("Pack Contrato");

        const reqCreated = await store.createRoomJoinRequest(
          created.campaignId,
          peerId,
          {
            userId: ownerUserId,
            displayName: "Viajero",
            savedCharacterId: saved.id,
            character: saved.sheet,
          },
        );
        expect(reqCreated.ok).toBe(true);
        if (reqCreated.ok) {
          const resolved = await store.resolveRoomJoinRequest(
            created.campaignId,
            hostId,
            reqCreated.request.id,
            { status: "rejected", note: "Prueba contrato" },
          );
          expect(resolved.ok).toBe(true);
        }

        const closedRoom = await store.closeRoom(created.campaignId, hostId);
        expect(closedRoom?.roomCode).toBeNull();
        expect(closedRoom?.members).toHaveLength(1);
        expect(isRemoteRoomActive(closedRoom)).toBe(false);
        expect(await store.loadCampaign(created.campaignId, peerId)).toBeNull();
      } finally {
        if (savedCharId) {
          await store.deleteSavedCharacter(savedCharId, {
            guestId: peerId,
            userId: ownerUserId,
          });
        }
        await store.deleteAdventurePack(customPackSlug, hostId, ownerUserId);
        if (createdCampaignId) {
          await store.deleteCampaign(createdCampaignId, hostId);
        }
        await closeDbForTests();
        if (prevEnvUrl === undefined) {
          delete process.env.DATABASE_URL;
        } else {
          process.env.DATABASE_URL = prevEnvUrl;
        }
      }
    }, 90_000);
  },
);

describe.skipIf(!PG_URL)(
  "Regresión: campaña con pack custom y cookie de invitado rotada",
  () => {
    afterAll(async () => {
      await closeDbForTests();
    });

    it("loadCampaign y listCampaignsForGuest resuelven el pack por ownerUserId y no caen en Aguas Quietas", async () => {
      const prevEnvUrl = process.env.DATABASE_URL;
      process.env.DATABASE_URL = PG_URL!;

      const store = new SupabaseGameStore();
      const oldGuestId = randomUUID();
      const newGuestId = randomUUID();
      const ownerUserId = `user-${randomUUID()}`;
      const slug = `reg-cookie-${randomUUID().slice(0, 8)}`;
      let campaignId: string | null = null;

      try {
        const pack = {
          ...AGUAS_QUIETAS_PACK,
          id: slug,
          titleEs: "Pack Regresión Cookie",
        };
        // El pack se sube con el usuario autenticado y una cookie vieja.
        await store.upsertAdventurePack(oldGuestId, pack, ownerUserId);

        // La campaña se crea con otra cookie pero el mismo usuario.
        const created = await store.createCampaign({
          guestId: newGuestId,
          ownerUserId,
          adventureId: slug,
          presetId: "pc_kael",
        });
        campaignId = created.campaignId;
        expect(created.adventureId).toBe(slug);

        const loaded = await store.loadCampaign(created.campaignId, newGuestId);
        expect(loaded?.adventurePack?.id).toBe(slug);
        expect(loaded?.adventurePack?.titleEs).toBe("Pack Regresión Cookie");

        const listed = await store.listCampaignsForGuest(newGuestId, {
          limit: 10,
        });
        const item = listed.items.find(
          (i) => i.campaignId === created.campaignId,
        );
        expect(item?.adventureId).toBe(slug);
        expect(item?.sceneTitleEs).toBeTruthy();
      } finally {
        if (campaignId) {
          await store.deleteCampaign(campaignId, newGuestId);
        }
        await store.deleteAdventurePack(slug, oldGuestId, ownerUserId);
        await closeDbForTests();
        if (prevEnvUrl === undefined) {
          delete process.env.DATABASE_URL;
        } else {
          process.env.DATABASE_URL = prevEnvUrl;
        }
      }
    }, 60_000);
  },
);
