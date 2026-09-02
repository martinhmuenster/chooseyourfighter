function barColor(percent: number): string {
  if (percent > 50) return "bg-emerald-500";
  if (percent > 20) return "bg-yellow-500";
  return "bg-red-500";
}

export function HpBar({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
      <div
        className={`h-full ${barColor(clamped)} transition-all duration-300`}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
