"use client";

import { PlusCircleIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

export function NewChatButton({ onNewGame }: { onNewGame?: () => void }) {
  if (onNewGame) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Partida nueva"
        title="Partida nueva"
        onClick={onNewGame}
        className="rounded-none max-sm:size-8 max-sm:gap-0 max-sm:px-0 max-sm:text-[0px]"
      >
        <PlusCircleIcon data-icon="inline-start" className="size-3.5" />
        Partida nueva
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label="Partida nueva"
      title="Partida nueva"
      className="rounded-none max-sm:size-8 max-sm:gap-0 max-sm:px-0 max-sm:text-[0px]"
      render={
        // eslint-disable-next-line @next/next/no-html-link-for-pages
        <a href="/" />
      }
      nativeButton={false}
    >
      <PlusCircleIcon data-icon="inline-start" className="size-3.5" />
      Partida nueva
    </Button>
  );
}
