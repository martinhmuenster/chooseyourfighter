"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BattleDeadEnd } from "@/components/BattleDeadEnd";
import { PixelEmoji } from "@/components/PixelEmoji";
import { api } from "@/lib/client/api";
import { loadIdentity, loadPlayerName, saveIdentity, savePlayerName } from "@/lib/client/battle-identity";
import type { BattleStateView, Side } from "@/lib/battle-types";

// Where the share link lands: the challenged player sees who is waiting and
// takes side B. The seat is claimed first, so two people opening the link
// cannot both draft a team only for one of them to be turned away; the team
// is picked in the lobby, where the challenger can see them arrive.
export default function JoinPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [state, setState] = useState<BattleStateView | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The battle does not exist any more (an old link, or a reseeded database).
  const [notFound, setNotFound] = useState(false);
  // Someone else claimed side B between this page loading and the click.
  const [seatTaken, setSeatTaken] = useState(false);
  const [name, setName] = useState("");
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    // A player who already holds a seat here belongs in the arena, not the door.
    if (loadIdentity(id)) {
      router.replace(`/battle/${id}`);
      return;
    }
    // Client-only reads: the remembered name and the battle's current state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(loadPlayerName());
    api<BattleStateView>(`/api/battles/${id}`).then((res) => {
      if (res.ok) {
        setState(res.body);
      } else {
        setError(res.error);
        setNotFound(res.status === 404);
      }
    });
  }, [id, router]);

  async function join() {
    setJoining(true);
    setError(null);
    savePlayerName(name.trim());
    const res = await api<{ battleId: string; side: Side; token: string }>(`/api/battles/${id}/join`, {
      body: { name: name.trim() || undefined },
    });
    if (!res.ok) {
      if (res.status === 409) setSeatTaken(true);
      else if (res.status === 404) setNotFound(true);
      else setError(res.error);
      setJoining(false);
      return;
    }
    saveIdentity(id, { side: res.body.side, token: res.body.token, name: name.trim() || undefined });
    router.push(`/battle/${id}`);
  }

  if (notFound) {
    return <BattleDeadEnd title="This battle link has expired." detail="The battle it pointed to no longer exists." />;
  }
  if (error && !state) {
    return <BattleDeadEnd title="Couldn't load this battle." detail={error} />;
  }
  if (!state) {
    return <main className="flex-1 flex items-center justify-center font-pixel text-[11px] text-zinc-400">Loading...</main>;
  }
  if (state.status === "team_a_won" || state.status === "team_b_won" || state.status === "draw") {
    const result =
      state.status === "draw" ? "It ended in a draw." : `${state.names[state.status === "team_a_won" ? "A" : "B"]} won.`;
    return (
      <BattleDeadEnd
        title="This battle is over."
        detail={result}
        secondary={{ href: `/battle/${id}`, label: "See how it ended" }}
      />
    );
  }
  if (state.joined.B || seatTaken) {
    return (
      <BattleDeadEnd
        title="This battle already has both players."
        detail={seatTaken ? "Someone else took the seat just before you." : undefined}
        secondary={{ href: `/battle/${id}`, label: "Watch it instead" }}
      />
    );
  }

  return (
    <main className="flex-1 flex flex-col items-center gap-8 p-6 sm:p-10">
      <div className="pixel-panel flex flex-col items-center gap-3 p-5 text-center">
        <p className="font-pixel text-[12px] leading-relaxed">{state.names.A} challenges you!</p>
        {state.sideA.fighters.length > 0 ? (
          <div className="flex gap-3">
            {state.sideA.fighters.map((f) => (
              <div key={f.slot} className="flex flex-col items-center gap-1">
                <PixelEmoji emoji={f.emoji} size={48} grid={16} />
                <span className="text-xs text-zinc-300">{f.name}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-400">They are still picking their team.</p>
        )}
        {state.goofyMode && <p className="font-pixel text-[9px] text-amber-300">goofy mode is on</p>}
      </div>

      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={24}
        placeholder="Your name (optional)"
        className="w-full max-w-sm border-2 border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-200 focus:outline-none"
      />

      <button
        type="button"
        disabled={joining}
        onClick={join}
        className="font-pixel text-[10px] border-2 border-emerald-300 bg-emerald-700 px-4 py-2.5 text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-30 active:translate-y-px"
      >
        {joining ? "Joining..." : "Accept the challenge"}
      </button>
      <p className="max-w-sm text-center text-sm text-zinc-400">You pick your team next.</p>
      {error && <p className="text-red-400">{error}</p>}
    </main>
  );
}
