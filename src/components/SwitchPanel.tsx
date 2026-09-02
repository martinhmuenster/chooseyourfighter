import { FighterCard } from "./FighterCard";
import type { FighterSlotView } from "@/lib/battle-engine";

export function SwitchPanel({
  fighters,
  activeSlot,
  forced,
  disabled,
  onSwitch,
  onCancel,
}: {
  fighters: FighterSlotView[];
  activeSlot: number;
  forced: boolean;
  disabled?: boolean;
  onSwitch: (slot: number) => void;
  onCancel?: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-900 p-3">
      <p className="text-sm text-zinc-400">
        {forced ? "Your fighter fainted — choose a replacement." : "Choose a fighter to switch in."}
      </p>
      <div className="flex gap-2">
        {fighters.map((f) => (
          <FighterCard
            key={f.slot}
            name={f.name}
            emoji={f.emoji}
            hpPercent={f.hpPercent}
            currentHp={f.currentHp}
            maxHp={f.maxHp}
            fainted={f.fainted}
            active={f.slot === activeSlot}
            onClick={f.fainted || f.slot === activeSlot || disabled ? undefined : () => onSwitch(f.slot)}
          />
        ))}
      </div>
      {!forced && onCancel && (
        <button type="button" onClick={onCancel} className="self-start text-xs text-zinc-500 hover:text-zinc-300">
          Cancel
        </button>
      )}
    </div>
  );
}
