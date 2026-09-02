"use client";

import { useEffect, useState } from "react";
import type { BattleStateView } from "@/lib/battle-types";
import { PixelEmoji } from "./PixelEmoji";

// A pvp battle before the second player arrives: the share link, and the
// creator's team so the wait isn't a blank screen. The hook keeps polling
// underneath, so this swaps to the arena on its own the moment someone joins.
export function Lobby({ state }: { state: BattleStateView }) {
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // The share URL needs window.location, which only exists on the client.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLink(`${window.location.origin}/battle/${state.id}/join`);
  }, [state.id]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the link is still selectable below.
    }
  }

  return (
    <div className="pixel-panel flex flex-col gap-5 p-6">
      <p className="font-pixel text-[12px] leading-relaxed">Waiting for an opponent...</p>
      <p className="text-sm text-zinc-400">
        Send this link to a friend. They draft their own team on their device, and the battle starts as soon as they
        join.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="flex-1 border-2 border-zinc-500 bg-zinc-900 px-3 py-2 font-mono text-xs text-zinc-200"
        />
        <button
          type="button"
          onClick={copy}
          className="font-pixel text-[10px] border-2 border-emerald-400 bg-zinc-800 px-4 py-2 text-emerald-200 hover:bg-zinc-700"
        >
          {copied ? "Copied!" : "Copy link"}
        </button>
      </div>
      <div className="flex flex-col gap-2">
        <p className="font-pixel text-[9px] text-zinc-500">Your team</p>
        <div className="flex gap-3">
          {state.sideA.fighters.map((f) => (
            <div key={f.slot} className="flex flex-col items-center gap-1">
              <PixelEmoji emoji={f.emoji} size={56} grid={18} />
              <span className="text-xs text-zinc-300">{f.name}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="animate-pulse font-pixel text-[9px] text-zinc-500">Listening for a challenger</p>
    </div>
  );
}
