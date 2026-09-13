"use client";

import { useEffect, useState } from "react";
import type { BattleStateView, Side } from "@/lib/battle-types";
import { otherSide } from "@/lib/battle-types";
import { api } from "@/lib/client/api";
import { DraftGrid } from "./DraftGrid";
import { PixelEmoji } from "./PixelEmoji";

// A pvp battle before it starts: the share link, this player's draft (or
// their locked-in team), and where the other player has got to. The hook
// keeps polling underneath, so this swaps to the arena on its own the moment
// both teams are in.
export function Lobby({
  state,
  mySide,
  token,
  onTeamSubmitted,
}: {
  state: BattleStateView;
  mySide: Side;
  token: string | null;
  onTeamSubmitted: () => void;
}) {
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  async function submitTeam(fighterIds: number[]) {
    setSubmitting(true);
    setError(null);
    const res = await api<{ ok: true }>(`/api/battles/${state.id}/team`, { body: { fighterIds }, token });
    if (!res.ok) {
      setError(res.error);
      setSubmitting(false);
      return;
    }
    onTeamSubmitted();
    setSubmitting(false);
  }

  const theirSide = otherSide(mySide);
  const mine = state[mySide === "A" ? "sideA" : "sideB"];
  const theirs = state[theirSide === "A" ? "sideA" : "sideB"];
  const iHaveTeam = mine.fighters.length > 0;
  const theyJoined = state.joined[theirSide];
  const theyHaveTeam = theirs.fighters.length > 0;
  const theirName = state.names[theirSide];

  const theirStatus = !theyJoined
    ? "Nobody has opened the link yet."
    : theyHaveTeam
      ? `${theirName} is ready.`
      : `${theirName} has joined and is picking a team.`;

  return (
    <div className="flex flex-col gap-4">
      {/* The link comes first: it exists before anyone has drafted, so it
          can be sent while both players pick. Only the creator's page shows
          it, and only until someone has taken it up. */}
      {mySide === "A" && !theyJoined && (
        <div className="pixel-panel flex flex-col gap-3 p-5">
          <p className="font-pixel text-[11px] leading-relaxed">Send this link to a friend</p>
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
          <p className="text-sm text-zinc-400">They pick their own team on their device. Pick yours below meanwhile.</p>
        </div>
      )}

      <div className="pixel-panel flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="font-pixel text-[9px] text-zinc-500">{theirName}</p>
          <p className="animate-pulse font-pixel text-[9px] text-zinc-500">{theirStatus}</p>
        </div>
        {theyHaveTeam && (
          <div className="flex gap-3">
            {theirs.fighters.map((f) => (
              <div key={f.slot} className="flex flex-col items-center gap-1">
                <PixelEmoji emoji={f.emoji} size={48} grid={16} />
                <span className="text-xs text-zinc-300">{f.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {iHaveTeam ? (
        <div className="pixel-panel flex flex-col gap-3 p-5">
          <p className="font-pixel text-[9px] text-zinc-500">Your team</p>
          <div className="flex gap-3">
            {mine.fighters.map((f) => (
              <div key={f.slot} className="flex flex-col items-center gap-1">
                <PixelEmoji emoji={f.emoji} size={56} grid={18} />
                <span className="text-xs text-zinc-300">{f.name}</span>
              </div>
            ))}
          </div>
          <p className="text-sm text-zinc-400">
            {theyHaveTeam ? "Starting..." : "The battle starts as soon as both teams are in."}
          </p>
        </div>
      ) : (
        <div className="pixel-panel flex flex-col items-center gap-4 p-5">
          <DraftGrid confirmLabel="Lock in team" busy={submitting} onConfirm={submitTeam} />
          {error && <p className="text-red-400">{error}</p>}
        </div>
      )}
    </div>
  );
}
