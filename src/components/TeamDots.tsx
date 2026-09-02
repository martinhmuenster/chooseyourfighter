import type { FighterSlotView } from "@/lib/battle-types";
import { PixelEmoji } from "./PixelEmoji";

// The row of tiny team icons above each side, like the ball row in a link
// battle: who is still standing, who is out, who is on the field.
export function TeamDots({
  fighters,
  activeSlot,
  align,
}: {
  fighters: FighterSlotView[];
  activeSlot: number;
  align: "left" | "right";
}) {
  return (
    <div className={`flex gap-1.5 ${align === "right" ? "justify-end" : ""}`}>
      {fighters.map((f) => (
        <div
          key={f.slot}
          title={`${f.name} — ${f.fainted ? "fainted" : `${f.hpPercent}% HP`}`}
          className={[
            "flex h-7 w-7 items-center justify-center border-2 bg-zinc-900",
            f.slot === activeSlot ? "border-emerald-400" : "border-zinc-600",
            f.fainted ? "opacity-35 grayscale" : "",
          ].join(" ")}
        >
          <PixelEmoji emoji={f.emoji} size={18} grid={12} />
        </div>
      ))}
    </div>
  );
}
