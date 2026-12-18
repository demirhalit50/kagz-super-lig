import {
  ApiRequestError,
  MATCH_FIXING_CLAIM_MAX,
  MATCH_FIXING_CLAIM_MIN,
  MATCH_FIXING_CLAIM_STATUS_LABELS,
  type Fixture,
} from "@kagz/shared";
import { Flag } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionSheet, fieldClass } from "@/features/admin/ActionSheet";
import { useCreateMatchFixingClaim, useMyMatchFixingClaims } from "@/hooks/queries";
import { cn } from "@/lib/utils";

const ERRORS: Record<string, string> = {
  no_club: "Şike iddiası için bir kulübün olmalı.",
  fixture_not_played: "Yalnızca oynanmış lig maçı için iddiada bulunulur.",
  claim_limit: "Bu sezonki iddia hakkın bitti.",
  already_claimed: "Bu maç için zaten iddiada bulundun.",
  own_match: "Kendi maçın için iddiada bulunamazsın.",
};

function claimError(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError && ERRORS[err.code]) return ERRORS[err.code]!;
  return "İddia gönderilemedi. Tekrar dene.";
}

/**
 * Şike iddiası (GAME_DESIGN › Admin paneli ve güven › Şike tespiti). Kulübü olan menajer oynanmış
 * bir lig maçı için gerekçesiyle adminlere başvurur; hakkı sezonda sınırlıdır. Kendi kulübünün
 * maçında kart görünmez (Halit kararı, 2026-12-18). Karar ve gerekçe yalnızca iddia edene ve
 * adminlere görünür.
 */
export function MatchFixingClaimCard({
  fixture,
  myClubId,
}: {
  fixture: Fixture;
  myClubId: string | null;
}) {
  const league = (fixture.competition ?? "league") === "league";
  const own = fixture.homeClubId === myClubId || fixture.awayClubId === myClubId;
  const enabled = !!myClubId && !own && league && fixture.status === "played";
  const mine = useMyMatchFixingClaims(enabled);
  const [open, setOpen] = useState(false);
  if (!enabled || !mine.data) return null;
  const claim = mine.data.claims.find((c) => c.fixtureId === fixture.id);
  const { remaining, limit } = mine.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Flag className="size-4" aria-hidden /> Şike iddiası
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {claim ? (
          <>
            <p className="flex flex-wrap items-center gap-2">
              Bu maç için iddiada bulundun.
              <Badge
                variant={
                  claim.status === "upheld"
                    ? "danger"
                    : claim.status === "rejected"
                      ? "outline"
                      : "warning"
                }
              >
                {MATCH_FIXING_CLAIM_STATUS_LABELS[claim.status]}
              </Badge>
            </p>
            <p className="text-muted">Gerekçen: {claim.reason}</p>
            {claim.decisionNote && <p>Adminin notu: {claim.decisionNote}</p>}
          </>
        ) : (
          <>
            <p className="text-muted">
              Bu maçta bir takımın bilerek kaybettiğini düşünüyorsan adminlere bildir. Bu sezon{" "}
              {limit} hakkından {remaining} tanesi kaldı. İddian herkese açık değildir.
            </p>
            <Button
              variant="outline"
              className="self-start"
              disabled={remaining === 0}
              onClick={() => setOpen(true)}
            >
              {remaining === 0 ? "Hakkın bitti" : "Şike iddiasında bulun"}
            </Button>
          </>
        )}
      </CardContent>
      {open && <ClaimSheet fixtureId={fixture.id} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function ClaimSheet({ fixtureId, onClose }: { fixtureId: string; onClose: () => void }) {
  const create = useCreateMatchFixingClaim(fixtureId);
  const [reason, setReason] = useState("");
  const length = reason.trim().length;
  return (
    <ActionSheet
      title="Şike iddiası"
      submitLabel="Adminlere gönder"
      submitting={create.isPending}
      canSubmit={length >= MATCH_FIXING_CLAIM_MIN && length <= MATCH_FIXING_CLAIM_MAX}
      error={claimError(create.error)}
      publicLog={false}
      onClose={onClose}
      onSubmit={() => create.mutate(reason.trim(), { onSuccess: onClose })}
    >
      <label className="flex flex-col gap-1 text-sm">
        Neden şike olduğunu düşünüyorsun?
        <textarea
          className={cn(fieldClass, "min-h-24")}
          value={reason}
          maxLength={MATCH_FIXING_CLAIM_MAX}
          onChange={(e) => setReason(e.target.value)}
        />
        <span className="text-xs text-muted">
          En az {MATCH_FIXING_CLAIM_MIN} karakter. Bir hakkın gider; adminler maçı inceleyip karar
          verir.
        </span>
      </label>
    </ActionSheet>
  );
}
