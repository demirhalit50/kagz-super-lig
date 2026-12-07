import { KAGZ_FULL_NAME } from "@/components/brand/Logo";
import { HowToPlayContent } from "@/features/how-to-play/HowToPlay";
import { UserGuide } from "@/features/how-to-play/UserGuide";
import { useMe } from "@/hooks/queries";
import { LoadingList, PageTitle } from "./common";

/** "Nasıl oynanır": turun bütün adımları tek sayfada, altında ayrıntılı kullanım kılavuzu. */
export function HowToPlayPage() {
  const me = useMe();
  if (me.isLoading) return <LoadingList rows={3} />;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <div>
          <PageTitle>Nasıl oynanır</PageTitle>
          <p className="-mt-3 text-sm text-muted">KAGZ: {KAGZ_FULL_NAME}</p>
        </div>
        <HowToPlayContent isGuest={me.data?.user?.role === "guest"} />
      </div>
      <UserGuide />
    </div>
  );
}
