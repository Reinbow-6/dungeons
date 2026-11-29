import type { Metadata } from "next";

import { Chat } from "@/components/chat";
import { MODELS } from "@/lib/models";

export const metadata: Metadata = {
  title: "Dungeons — Crónicas de Rol con IA",
  description:
    "Crónicas interactivas de rol guiadas por IA Dungeon Master. Jugá en solitario o en mesa local con dados digitales o físicos.",
};

export default function Page() {
  return <Chat models={MODELS} />;
}
