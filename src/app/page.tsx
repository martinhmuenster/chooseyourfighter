"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DraftGrid } from "@/components/DraftGrid";

export default function Home() {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [goofyMode, setGoofyMode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startBattle(fighterIds: number[]) {
    setStarting(true);
    setError(null);
    try {
      const res = await fetch("/api/battles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerFighterIds: fighterIds, goofyMode }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? `Request failed (${res.status})`);
        return;
      }
      router.push(`/battle/${body.battleId}`);
    } catch {
      setError("Network error");
    } finally {
      setStarting(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col items-center justify-center gap-6 bg-zinc-950 text-white p-8">
      <h1 className="text-3xl font-bold">Choose Your Fighter</h1>
      <button
        type="button"
        role="switch"
        aria-checked={goofyMode}
        onClick={() => setGoofyMode((on) => !on)}
        className={[
          "flex items-center gap-3 rounded-lg border px-4 py-2 text-sm transition",
          goofyMode
            ? "border-amber-500 bg-amber-950/40 text-amber-200"
            : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600",
        ].join(" ")}
      >
        <span
          className={[
            "relative h-5 w-9 shrink-0 rounded-full transition",
            goofyMode ? "bg-amber-500" : "bg-zinc-700",
          ].join(" ")}
        >
          <span
            className={[
              "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
              goofyMode ? "left-4.5" : "left-0.5",
            ].join(" ")}
          />
        </span>
        <span className="font-medium">Goofy mode {goofyMode ? "on" : "off"}</span>
        <span className="text-xs opacity-70">— absurd moves hit harder</span>
      </button>
      <DraftGrid onConfirm={startBattle} />
      {starting && <p className="text-zinc-500">Starting battle...</p>}
      {error && <p className="text-red-400">{error}</p>}
    </main>
  );
}
