import Link from "next/link";

// Where a battle link lands when there is no game to play from it: the
// battle is gone (an old link, or a reseeded database), it is over, or both
// seats are taken. Always offers a new game first, since that is what someone
// holding a dead link most likely wants; `secondary` can still point at the
// battle itself (to watch it, or see how it ended).
export function BattleDeadEnd({
  title,
  detail,
  secondary,
}: {
  title: string;
  detail?: string;
  secondary?: { href: string; label: string };
}) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="pixel-panel flex max-w-sm flex-col items-center gap-3 p-5">
        <p className="font-pixel text-[12px] leading-relaxed text-white">{title}</p>
        {detail && <p className="text-sm text-zinc-400">{detail}</p>}
      </div>
      <Link
        href="/"
        className="font-pixel text-[10px] border-2 border-emerald-300 bg-emerald-700 px-4 py-2.5 text-white transition hover:bg-emerald-600 active:translate-y-px"
      >
        Start a new battle
      </Link>
      {secondary && (
        <Link href={secondary.href} className="font-pixel text-[10px] text-zinc-400 underline hover:text-zinc-200">
          {secondary.label}
        </Link>
      )}
    </main>
  );
}
