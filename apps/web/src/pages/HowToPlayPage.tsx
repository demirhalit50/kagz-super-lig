import { HowToPlayContent } from "@/features/how-to-play/HowToPlay";
import { useMe } from "@/hooks/queries";
import { LoadingList, PageTitle } from "./common";

/** "Nasıl oynanır": turun bütün adımları tek sayfada. */
export function HowToPlayPage() {
  const me = useMe();
  if (me.isLoading) return <LoadingList rows={3} />;
  return (
    <div className="flex flex-col gap-4">
      <PageTitle>Nasıl oynanır</PageTitle>
      <HowToPlayContent isGuest={me.data?.user?.role === "guest"} />
    </div>
  );
}
