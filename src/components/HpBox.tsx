import type { FighterSlotView } from "@/lib/battle-types";
import { describeEffects } from "@/lib/status-effects";

function barColor(percent: number): string {
  if (percent > 50) return "#4ade80";
  if (percent > 20) return "#facc15";
  return "#f87171";
}

// The Showdown-style status box that floats beside a fighter: name, a chunky
// HP bar, and condition chips.
export function HpBox({ fighter, align }: { fighter: FighterSlotView; align: "left" | "right" }) {
  const percent = Math.max(0, Math.min(100, fighter.hpPercent));
  return (
    <div
      className={`pixel-panel px-2 py-1.5 min-w-[150px] max-w-[190px] sm:px-3 sm:py-2 sm:min-w-[180px] sm:max-w-[240px] ${align === "right" ? "text-right" : ""}`}
    >
      <div className={`flex items-baseline gap-2 ${align === "right" ? "flex-row-reverse" : ""}`}>
        <span className="font-pixel text-[10px] leading-snug break-words min-w-0 sm:text-[11px]" title={fighter.name}>
          {fighter.name}
        </span>
      </div>
      <div className={`mt-1.5 flex items-center gap-1.5 sm:mt-2 ${align === "right" ? "flex-row-reverse" : ""}`}>
        <span className="font-pixel text-[9px] text-amber-300">HP</span>
        <div className="h-2.5 flex-1 border-2 border-zinc-300 bg-zinc-900 overflow-hidden">
          <div className="hp-fill h-full" style={{ width: `${percent}%`, backgroundColor: barColor(percent) }} />
        </div>
      </div>
      <div className={`mt-1 font-pixel text-[9px] text-zinc-300 tabular-nums`}>
        {fighter.currentHp}/{fighter.maxHp}
      </div>
      {fighter.statuses.length > 0 && (
        <div className={`mt-1.5 flex flex-wrap gap-1 ${align === "right" ? "justify-end" : ""}`}>
          {fighter.statuses.map((s) => {
            const fx = describeEffects(s.effects);
            return (
              <span
                key={s.name}
                title={`${s.name} — ${
                  s.turnsRemaining === null
                    ? "lingers until cured"
                    : `${s.turnsRemaining} turn${s.turnsRemaining === 1 ? "" : "s"} left`
                }${fx ? `; ${fx}` : ""}`}
                className="border border-amber-500/70 bg-amber-950/70 px-1 text-[8px] leading-tight text-amber-200 truncate max-w-full sm:text-[9px]"
              >
                {s.name}
                {s.turnsRemaining === null ? "" : ` ${s.turnsRemaining}`}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
