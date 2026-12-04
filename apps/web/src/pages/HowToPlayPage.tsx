import { KAGZ_FULL_NAME } from "@/components/brand/Logo";
import { HowToPlayContent } from "@/features/how-to-play/HowToPlay";
import { useMe } from "@/hooks/queries";
import { LoadingList, PageTitle } from "./common";

/** "Nasıl oynanır": turun bütün adımları tek sayfada. */
export function HowToPlayPage() {
  const me = useMe();
  if (me.isLoading) return <LoadingList rows={3} />;
  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageTitle>Nasıl oynanır</PageTitle>
        <p className="-mt-3 text-sm text-muted">KAGZ: {KAGZ_FULL_NAME}</p>
      </div>
      <HowToPlayContent isGuest={me.data?.user?.role === "guest"} />
    </div>
  );
}
