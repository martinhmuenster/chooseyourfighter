"use client";

import { useEffect, useState } from "react";

export function MoveInput({
  fighterId,
  disabled,
  onSubmit,
}: {
  fighterId: number;
  disabled?: boolean;
  onSubmit: (text: string) => void;
}) {
  const [presets, setPresets] = useState<string[]>([]);
  const [text, setText] = useState("");

  useEffect(() => {
    // Clear stale presets before fetching the new fighter's, synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPresets([]);
    fetch(`/api/fighters/${fighterId}/presets`)
      .then((res) => res.json())
      .then((body) => setPresets(body.presets ?? []))
      .catch(() => {});
  }, [fighterId]);

  function submit(moveText: string) {
    const trimmed = moveText.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
    setText("");
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {presets.map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={disabled}
            onClick={() => submit(preset)}
            className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:border-zinc-500 disabled:opacity-30"
          >
            {preset}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
        className="flex gap-2"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={disabled}
          placeholder="Type a move..."
          className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={disabled || !text.trim()}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-30 hover:bg-emerald-500"
        >
          Attack
        </button>
      </form>
    </div>
  );
}
