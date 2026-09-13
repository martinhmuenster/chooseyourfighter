"use client";

import { useEffect, useRef, useState } from "react";
import type { EventBatch, TurnEvent } from "@/lib/battle-types";
import { api } from "@/lib/client/api";
import { MAX_COMMENT_LENGTH } from "@/lib/battle-feedback-shared";

function beatClass(kind: TurnEvent["kind"]): string {
  switch (kind) {
    case "faint":
    case "battle_end":
      return "font-semibold text-amber-300";
    case "move":
    case "switch":
      return "text-zinc-100";
    case "damage":
    case "status_damage":
      return "text-red-300";
    case "heal":
    case "status_heal":
      return "text-emerald-300";
    case "skipped":
    case "status_applied":
    case "status_removed":
    case "status_cleared":
    case "status_expired":
      return "text-violet-300";
    case "blocked":
    case "environment":
    case "environment_expired":
      return "text-sky-300";
    default:
      return "text-zinc-400";
  }
}

// The log reads newest turn first, so the turn that is landing (or has just
// landed) is always at the top with no scrolling. Within a turn the beats stay
// in the order they happened: a turn and the free replacement that followed
// it share a turn number and are read top to bottom as one story.
type Block = { key: string; events: TurnEvent[]; live: boolean; batchId: number | null };
type TurnGroup = { turnNumber: number; blocks: Block[] };

function groupByTurn(history: EventBatch[], playback: TurnEvent[], playbackTurn: number | null): TurnGroup[] {
  const groups: TurnGroup[] = [];
  const add = (turnNumber: number, block: Block) => {
    const last = groups[groups.length - 1];
    if (last && last.turnNumber === turnNumber) last.blocks.push(block);
    else groups.push({ turnNumber, blocks: [block] });
  };
  for (const batch of history)
    add(batch.turnNumber, { key: `batch-${batch.id}`, events: batch.events, live: false, batchId: batch.id });
  if (playback.length) {
    const last = groups[groups.length - 1];
    // A beat still landing has no settled batch to pin a comment to; it gets
    // one a moment later, when the batch joins the history.
    add(playbackTurn ?? last?.turnNumber ?? 0, { key: "live", events: playback, live: true, batchId: null });
  }
  return groups.reverse();
}

// One beat's comment box: opened from the beat, closed when it is sent or
// dismissed. Kept inline rather than in a modal so the line being commented on
// stays visible above it.
function CommentBox({ onSend, onCancel }: { onSend: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSend(text.trim());
      }}
      className="mt-1 flex gap-1"
    >
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        maxLength={MAX_COMMENT_LENGTH}
        placeholder="What's wrong with this?"
        className="min-w-0 flex-1 border border-zinc-600 bg-zinc-900 px-1.5 py-1 text-xs text-white placeholder:text-zinc-600 focus:border-zinc-300 focus:outline-none"
      />
      <button
        type="submit"
        disabled={!text.trim()}
        className="border border-emerald-500/70 bg-zinc-800 px-2 font-pixel text-[8px] text-emerald-200 disabled:opacity-40"
      >
        Send
      </button>
    </form>
  );
}

// The log renders the same beats it plays back, so a turn looks identical
// while it is landing and after it has settled. `history` is every batch the
// client has fully shown; `playback` is the batch in progress, beat by beat,
// and `playbackTurn` the turn it belongs to.
//
// Every settled beat can be commented on. The comment is feedback on the
// game's judgment, so it is pinned to the one line the reader objects to
// rather than to the turn as a whole.
export function BattleLog({
  history,
  playback = [],
  playbackTurn = null,
  className,
  battleId,
  token,
  commented,
}: {
  history: EventBatch[];
  playback?: TurnEvent[];
  playbackTurn?: number | null;
  className?: string;
  battleId: string;
  token: string | null;
  commented: Record<number, number[]>;
}) {
  // The beat whose box is open, as "<batchId>:<beatIndex>", and the ones sent
  // in this session so the tick appears before the next poll confirms it.
  const [openBeat, setOpenBeat] = useState<string | null>(null);
  const [justSent, setJustSent] = useState<string[]>([]);
  const [sendError, setSendError] = useState<string | null>(null);

  const send = async (batchId: number, beatIndex: number, comment: string) => {
    const key = `${batchId}:${beatIndex}`;
    setOpenBeat(null);
    setJustSent((sent) => [...sent, key]);
    setSendError(null);
    const res = await api<{ ok: true }>(`/api/battles/${battleId}/feedback`, {
      body: { batchId, beatIndex, comment },
      token,
    });
    if (!res.ok) {
      setJustSent((sent) => sent.filter((k) => k !== key));
      setSendError(res.error === "already_commented" ? "You already commented on that." : res.error);
    }
    // Nothing else to do: the tick is already showing, and the next poll
    // brings the server's own list of commented beats.
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  // The drawn scroll thumb, as percentages of the track. Null when the log
  // fits and there is nothing to scroll.
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null);

  // A new turn starting is the one moment the reader's place is overridden:
  // the turn lands at the top, so that is where the view goes.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && playback.length === 1) el.scrollTop = 0;
  }, [playback.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const overflow = el.scrollHeight - el.clientHeight;
      if (overflow <= 1) {
        setThumb(null);
        return;
      }
      setThumb({
        top: (el.scrollTop / el.scrollHeight) * 100,
        height: (el.clientHeight / el.scrollHeight) * 100,
      });
    };
    // Measuring has to happen once the content is in the DOM.
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [history, playback]);

  const groups = groupByTurn(history, playback, playbackTurn);
  const empty = groups.length === 0;

  return (
    <div className={`pixel-panel flex flex-col overflow-hidden ${className ?? ""}`}>
      <div className="flex items-baseline justify-between border-b-2 border-zinc-600 px-3 py-2 font-pixel text-[10px] text-zinc-300">
        <span>Battle log</span>
        <span className="text-[7px] text-zinc-500">newest first</span>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={scrollRef} className="scrollbar-none h-full overflow-y-auto px-3 py-2 pr-4 text-sm">
          {empty && <p className="text-zinc-500">The battle begins...</p>}
          {sendError && <p className="mb-1 text-xs text-red-400">{sendError}</p>}
          {groups.map((group) => (
            <div key={`turn-${group.turnNumber}`} className="mt-3 space-y-1 first:mt-0">
              {group.turnNumber > 0 && <p className="font-pixel text-[9px] text-zinc-500">Turn {group.turnNumber}</p>}
              {group.blocks.map((block) =>
                block.events.map((event, j) => {
                  const key = block.batchId === null ? null : `${block.batchId}:${j}`;
                  const isCommented =
                    key !== null &&
                    (justSent.includes(key) || (commented[block.batchId!] ?? []).includes(j));
                  return (
                    <div key={`${block.key}-${j}`} className="group/beat">
                      <p
                        className={`${block.live ? "animate-[fadeIn_150ms_ease-out] " : ""}${beatClass(event.kind)}`}
                      >
                        {event.text}
                        {key !== null && (
                          <button
                            type="button"
                            aria-label={isCommented ? "You commented on this" : "Comment on this"}
                            title={isCommented ? "You commented on this" : "Something wrong here? Tell the developer"}
                            onClick={() => setOpenBeat(openBeat === key ? null : key)}
                            className={`ml-1.5 align-middle font-pixel text-[8px] transition ${
                              isCommented
                                ? "text-emerald-400"
                                : "text-zinc-600 opacity-0 hover:text-zinc-300 focus:opacity-100 group-hover/beat:opacity-100 max-sm:opacity-60"
                            }`}
                          >
                            {isCommented ? "✓" : "💬"}
                          </button>
                        )}
                      </p>
                      {openBeat === key && key !== null && (
                        <CommentBox
                          onSend={(text) => send(block.batchId!, j, text)}
                          onCancel={() => setOpenBeat(null)}
                        />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ))}
        </div>
        {/* A scroll thumb that is always visible while there is more to read:
            a phone's own bar only shows mid-scroll, which hides that the log
            continues at all. */}
        {thumb && (
          <div className="pointer-events-none absolute inset-y-1 right-1 w-1.5 bg-zinc-800">
            <div
              className="absolute left-0 right-0 min-h-4 bg-zinc-400"
              style={{ top: `${thumb.top}%`, height: `${thumb.height}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
