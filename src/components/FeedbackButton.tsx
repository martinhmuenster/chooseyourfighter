"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/client/api";
import { MAX_COMMENT_LENGTH } from "@/lib/battle-feedback-shared";

type Status = "idle" | "sending" | "sent" | "error";

// General feedback, not about any one beat: a bug, a page, the game. A small
// button that opens a box underneath it. In a battle it is rendered in the
// header with the battle id and token, so the comment can be read against
// that battle's turns; elsewhere `FloatingFeedback` puts it in a corner.
export function FeedbackButton({
  battleId,
  token,
  align = "right",
  opensUpOnPhone = false,
}: {
  battleId?: string;
  token?: string | null;
  align?: "left" | "right";
  // For a button pinned to the bottom of a phone screen: the box opens
  // upward below sm and downward from sm up.
  opensUpOnPhone?: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // A click anywhere else closes the box, but never throws away what was typed.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const send = async () => {
    const comment = text.trim();
    if (!comment) return;
    setStatus("sending");
    const result = await api(`/api/feedback`, {
      body: { comment, page: pathname, battleId },
      token: token ?? null,
    });
    if (result.ok) {
      setStatus("sent");
      setText("");
      setError(null);
      setTimeout(() => {
        setOpen(false);
        setStatus("idle");
      }, 1200);
    } else {
      setStatus("error");
      setError(result.error);
    }
  };

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="border border-zinc-700 bg-zinc-900 px-2 py-1 font-pixel text-[8px] text-zinc-300 hover:border-zinc-400 hover:text-white"
      >
        💬 Feedback
      </button>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className={`pixel-panel absolute z-50 flex w-72 max-w-[calc(100vw-1rem)] flex-col gap-2 p-3 ${
            align === "right" ? "right-0" : "left-0"
          } ${opensUpOnPhone ? "bottom-full mb-2 sm:bottom-auto sm:top-full sm:mb-0 sm:mt-2" : "top-full mt-2"}`}
        >
          <label htmlFor="general-feedback" className="font-pixel text-[8px] leading-relaxed text-zinc-300">
            Anything on your mind? Bugs, ideas, what felt off.
          </label>
          <textarea
            id="general-feedback"
            autoFocus
            rows={4}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setOpen(false);
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
            }}
            maxLength={MAX_COMMENT_LENGTH}
            className="resize-none border border-zinc-600 bg-zinc-900 px-2 py-1.5 text-sm text-white placeholder:text-zinc-600 focus:border-zinc-300 focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500">
              {status === "sent" ? (
                <span className="text-emerald-300">Thanks!</span>
              ) : status === "error" ? (
                <span className="text-red-400">{error}</span>
              ) : (
                `${text.length}/${MAX_COMMENT_LENGTH}`
              )}
            </span>
            <button
              type="submit"
              disabled={!text.trim() || status === "sending"}
              className="border border-emerald-500/70 bg-zinc-800 px-3 py-1 font-pixel text-[8px] text-emerald-200 disabled:opacity-40"
            >
              {status === "sending" ? "Sending..." : "Send"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// For every page without a header of its own to sit in. The battle page
// renders the button in its header instead, where it cannot cover the
// action panel on a phone.
export function FloatingFeedback() {
  const pathname = usePathname();
  const inBattle = /^\/battle\/[^/]+\/?$/.test(pathname);
  if (inBattle) return null;
  return (
    // Bottom-right on a phone, where the top-right corner would sit on top
    // of each page's centred title; top-right from sm up, where there is room.
    <div className="fixed bottom-3 right-3 z-40 sm:bottom-auto sm:top-3">
      <FeedbackButton opensUpOnPhone />
    </div>
  );
}
