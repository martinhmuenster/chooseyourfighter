"use client";

import { useState } from "react";

export function DevPanel({ battleId, onReset }: { battleId: string; onReset?: () => void }) {
  const [preview, setPreview] = useState<string | null>(null);

  async function previewAiMove() {
    const res = await fetch(`/api/dev/battles/${battleId}/preview-ai-move`);
    const body = await res.json();
    setPreview(
      res.ok
        ? `${body.fighterName}: ${body.action.type === "move" ? body.action.text : `switch to slot ${body.action.toSlot}`}`
        : body.error
    );
  }

  async function resetBattle() {
    await fetch(`/api/dev/battles/${battleId}`, { method: "DELETE" });
    onReset?.();
  }

  return (
    <div className="fixed bottom-2 right-2 flex flex-col gap-1 rounded-lg border border-zinc-700 bg-zinc-950/90 p-2 text-xs text-zinc-400">
      <p className="font-semibold text-zinc-300">Dev Panel</p>
      <button type="button" onClick={previewAiMove} className="text-left hover:text-white">
        Preview AI move
      </button>
      {preview && <p className="text-zinc-500">{preview}</p>}
      <button type="button" onClick={resetBattle} className="text-left hover:text-red-400">
        Reset battle
      </button>
    </div>
  );
}
