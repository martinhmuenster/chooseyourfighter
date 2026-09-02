import { BattleView } from "@/components/BattleView";

export default async function BattlePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BattleView battleId={id} />;
}
