import type { Trade } from "@kagz/shared";
import { celebrate } from "@/lib/celebrate";
import { tradePerspective } from "./trade-utils";

export function announceTrade(trade: Trade, clubId: string) {
  if (
    trade.status !== "accepted" ||
    (clubId !== trade.receiverClubId && clubId !== trade.proposerClubId)
  )
    return;
  const p = tradePerspective(trade, clubId);
  const names = (p.get.length ? p.get : p.give)
    .map(({ player }) => player.firstName + " " + player.lastName)
    .join(", ");
  celebrate(
    {
      signing: true,
      size: "small",
      title:
        trade.kind === "loan"
          ? "Kiralama tamamlandı"
          : p.give.length && p.get.length
            ? "Takas tamamlandı"
            : "Transfer tamamlandı",
      subtitle: p.get.length ? names + " artık kadronda." : names + " için anlaşma sağlandı.",
    },
    `signing:${clubId}:${trade.id}`,
  );
}
