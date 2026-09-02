import type { ActiveStatus } from "@/lib/llm";
import { HpBar } from "./HpBar";

type FighterCardProps = {
  name: string;
  emoji: string;
  hpPercent?: number;
  currentHp?: number;
  maxHp?: number;
  fainted?: boolean;
  active?: boolean;
  selected?: boolean;
  statuses?: ActiveStatus[];
  onClick?: () => void;
};

export function FighterCard({
  name,
  emoji,
  hpPercent,
  currentHp,
  maxHp,
  fainted,
  active,
  selected,
  statuses,
  onClick,
}: FighterCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={[
        "flex flex-col items-center gap-1 rounded-lg border p-2 text-center transition w-24",
        active ? "border-emerald-500" : "border-zinc-800",
        selected ? "bg-zinc-800" : "bg-zinc-900",
        fainted ? "opacity-40 grayscale" : "",
        onClick ? "cursor-pointer hover:border-zinc-600" : "cursor-default",
      ].join(" ")}
    >
      <span className="text-3xl">{emoji}</span>
      <span className="text-xs text-zinc-300 truncate w-full">{name}</span>
      {hpPercent !== undefined && (
        <div className="w-full flex flex-col items-center gap-0.5">
          <HpBar percent={hpPercent} />
          {currentHp !== undefined && maxHp !== undefined && (
            <span className="text-[10px] text-zinc-500 tabular-nums">
              {currentHp}/{maxHp}
            </span>
          )}
        </div>
      )}
      {statuses && statuses.length > 0 && (
        <div className="flex flex-wrap justify-center gap-0.5 w-full">
          {statuses.map((s) => (
            <span
              key={s.name}
              title={`${s.name} — ${s.turnsRemaining} turn${s.turnsRemaining === 1 ? "" : "s"} left`}
              className="rounded bg-amber-900/60 px-1 text-[9px] leading-tight text-amber-200 truncate max-w-full"
            >
              {s.name} {s.turnsRemaining}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}
