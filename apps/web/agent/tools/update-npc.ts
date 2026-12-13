import {
  getNpcAffinityLabelEs,
  resolveNpcUpdate,
  ResolveNpcUpdateInputSchema,
  type ResolveNpcUpdateInput,
} from "@dungeons/rules";
import { tool } from "ai";

import { commitToolEvent, type DmToolRuntime } from "@/agent/tools/runtime";
import type { UpdateNpcToolOutput } from "@/agent/types";

export function createUpdateNpcTool(rt: DmToolRuntime) {
  return tool({
    description:
      "Registra un NPC relevante o actualiza su afinidad (-5 a +5), disposición, presencia en escena y un recuerdo corto persistente.",
    inputSchema: ResolveNpcUpdateInputSchema.pick({
      npcId: true,
      name: true,
      roleEs: true,
      affinity: true,
      affinityDelta: true,
      disposition: true,
      voiceArchetype: true,
      addSceneId: true,
      addMemory: true,
      encountered: true,
    }),
    execute: async (input: ResolveNpcUpdateInput): Promise<UpdateNpcToolOutput> => {
      const state = rt.getState();
      const result = resolveNpcUpdate(
        state,
        {
          ...input,
          source: "engine",
        },
        {
          rng: rt.rng,
          createId: rt.createId,
          now: rt.now,
        },
      );

      if (!result.ok) {
        return {
          ok: false,
          code: result.code,
          messageEs: result.messageEs,
        };
      }

      const staleErr = await commitToolEvent(rt, result.event, result.state);
      if (staleErr) return staleErr;
      const affinityLabelEs = getNpcAffinityLabelEs(result.npc.affinity);
      return {
        ok: true,
        messageEs: `${result.npc.name} (${result.created ? "registrado" : "actualizado"}): afinidad ${result.npc.affinity} (${affinityLabelEs}), disposición ${result.npc.disposition}.`,
        npcId: result.npc.id,
        name: result.npc.name,
        created: result.created,
        previousAffinity: result.previousAffinity,
        affinity: result.npc.affinity,
        affinityLabelEs,
        disposition: result.npc.disposition,
        memories: result.npc.memories,
        seq: result.event.seq,
      };
    },
  });
}
