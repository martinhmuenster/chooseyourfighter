"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DraftGrid } from "@/components/DraftGrid";
import { api } from "@/lib/client/api";
import { loadPlayerName, saveIdentity, savePlayerName } from "@/lib/client/battle-identity";
import type { Side } from "@/lib/battle-types";

type Mode = "ai" | "pvp";

function Toggle({
  on,
  onClick,
  label,
  hint,
  accent,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  hint: string;
  accent: "amber" | "sky";
}) {
  const colours =
    accent === "amber"
      ? "border-amber-400 bg-amber-950/40 text-amber-200"
      : "border-sky-400 bg-sky-950/40 text-sky-200";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      className={[
        "flex items-center gap-3 border-2 px-4 py-2 text-left transition",
        on ? colours : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-zinc-500",
      ].join(" ")}
    >
      <span className={`relative h-4 w-8 shrink-0 border-2 ${on ? "border-current" : "border-zinc-600"}`}>
        <span className={`absolute top-0 h-3 w-3 bg-current transition-all ${on ? "left-4" : "left-0"}`} />
      </span>
      <span className="flex flex-col">
        <span className="font-pixel text-[9px]">{label}</span>
        <span className="text-[11px] opacity-70">{hint}</span>
      </span>
    </button>
  );
}

export default function Home() {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [goofyMode, setGoofyMode] = useState(false);
  const [mode, setMode] = useState<Mode>("ai");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The remembered name lives in localStorage, which only exists client-side.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setName(loadPlayerName());
  }, []);

  // An AI battle starts with the team; a two-player one starts with a link,
  // so the creator can send it before drafting and both players draft in
  // the lobby while they wait for each other.
  async function start(fighterIds?: number[]) {
    setStarting(true);
    setError(null);
    savePlayerName(name.trim());
    const res = await api<{ battleId: string; side: Side; token: string }>("/api/battles", {
      body: { fighterIds, goofyMode, mode, name: name.trim() || undefined },
    });
    if (!res.ok) {
      setError(res.error);
      setStarting(false);
      return;
    }
    saveIdentity(res.body.battleId, { side: res.body.side, token: res.body.token, name: name.trim() || undefined });
    router.push(`/battle/${res.body.battleId}`);
  }

  return (
    <main className="flex-1 flex flex-col items-center gap-6 p-4 sm:gap-8 sm:p-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <h1 className="font-pixel text-lg leading-relaxed text-zinc-100 sm:text-2xl">Choose Your Fighter</h1>
        <p className="max-w-md text-sm text-zinc-400">
          Any fighter, any move
        </p>
      </div>

      <div className="flex w-full max-w-2xl flex-col gap-3 sm:flex-row sm:items-stretch">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
          placeholder="Your name (optional)"
          className="flex-1 border-2 border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-200 focus:outline-none"
        />
        <Toggle
          on={mode === "pvp"}
          onClick={() => setMode((m) => (m === "ai" ? "pvp" : "ai"))}
          label={mode === "pvp" ? "Challenge a friend" : "Battle the AI"}
          hint={mode === "pvp" ? "you get a link to send them" : "a random team from the pool"}
          accent="sky"
        />
        <Toggle
          on={goofyMode}
          onClick={() => setGoofyMode((on) => !on)}
          label={`Goofy mode ${goofyMode ? "on" : "off"}`}
          hint="absurd moves hit harder"
          accent="amber"
        />
      </div>

      {mode === "pvp" ? (
        <div className="flex flex-col items-center gap-3 text-center">
          <button
            type="button"
            disabled={starting}
            onClick={() => start()}
            className="font-pixel text-[10px] border-2 border-emerald-300 bg-emerald-700 px-4 py-2.5 text-white transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-30 active:translate-y-px"
          >
            {starting ? "Creating..." : "Create battle link"}
          </button>
          <p className="max-w-sm text-sm text-zinc-400">
            You get a link to send straight away. You both pick your teams while you wait for each other.
          </p>
        </div>
      ) : (
        <DraftGrid confirmLabel="Start battle" busy={starting} onConfirm={(ids) => start(ids)} />
      )}
      {error && <p className="text-red-400">{error}</p>}
    </main>
  );
}
