import {
  dayFormFromDigest,
  dayFormPreimage,
  matchInputPreimage,
  type Fixture,
  type MatchVerification,
} from "@kagz/shared";
import { CheckCircle2, Download, MinusCircle, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

/**
 * "Bu maç adil mi?" (GAME_DESIGN › Admin paneli ve güven › Doğrulanabilir maçlar). Oynanmış
 * maçın açıklanan seed'i ve girdisi tarayıcıda denetlenir; motor aynı girdiyle yeniden
 * oynatılır. Aynı denetimin komut satırı karşılığı `pnpm --filter @kagz/engine verify`.
 */

export type CheckState = boolean | null;
export interface VerificationResult {
  /** sha256(seed), maçtan önce fikstürde yayımlanan özetle aynı mı. */
  seed: CheckState;
  /** sha256(seed + girdi), kilitte yayımlanan girdi özetiyle aynı mı (özet yoksa null). */
  input: CheckState;
  /** Günün formları seed'den mi türetilmiş (girdide form yoksa null). */
  forms: CheckState;
  /** Yeniden oynatma aynı skor ve istatistikleri verdi mi (farklı motor sürümünde null). */
  replay: CheckState;
  replayScore: { home: number; away: number } | null;
  engineMismatch: string | null;
}

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Dört denetim. `publishedSeedHash`: maçtan önce fikstürde görünen özet. */
export async function verifyMatch(
  v: MatchVerification,
  publishedSeedHash: string,
): Promise<VerificationResult> {
  const seedHash = await sha256(v.seed);
  const seed = seedHash === publishedSeedHash && seedHash === v.seedHash;
  const input =
    v.inputHash === null
      ? null
      : (await sha256(matchInputPreimage(v.seed, v.input))) === v.inputHash;
  const players = [...v.input.home.players, ...v.input.away.players];
  let forms: CheckState = null;
  if (players.some((p) => p.form !== undefined)) {
    const digests = await Promise.all(players.map((p) => sha256(dayFormPreimage(v.seed, p.id))));
    forms = players.every((p, i) => (p.form ?? 0) === dayFormFromDigest(digests[i]!));
  }
  // Motor ağır: yalnızca doğrulama istenince yüklenir.
  const { ENGINE_VERSION, replayVerification } = await import("@kagz/engine");
  let replay: CheckState = null;
  let replayScore: VerificationResult["replayScore"] = null;
  let engineMismatch: string | null = null;
  if (v.engineVersion && v.engineVersion !== ENGINE_VERSION) {
    engineMismatch = `Maç motorun ${v.engineVersion} sürümüyle oynanmış; bu sayfadaki motor ${ENGINE_VERSION}.`;
  } else {
    const r = replayVerification(v);
    replay = r.ok;
    replayScore = r.score;
  }
  return { seed, input, forms, replay, replayScore, engineMismatch };
}

function Line({ state, children }: { state: CheckState; children: React.ReactNode }) {
  const Icon = state === null ? MinusCircle : state ? CheckCircle2 : XCircle;
  return (
    <li className="flex gap-2">
      <Icon
        aria-hidden
        className={
          state === null
            ? "mt-0.5 size-4 shrink-0 text-muted"
            : state
              ? "mt-0.5 size-4 shrink-0 text-success"
              : "mt-0.5 size-4 shrink-0 text-danger"
        }
      />
      <span>
        <span className="sr-only">
          {state === null ? "Denetlenmedi: " : state ? "Geçti: " : "Geçmedi: "}
        </span>
        {children}
      </span>
    </li>
  );
}

export function MatchVerificationPanel({ fixture }: { fixture: Fixture }) {
  const [data, setData] = useState<MatchVerification | null>(null);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setRunning(true);
    setFailed(false);
    try {
      const v = data ?? (await api.getMatchVerification({ params: { fixtureId: fixture.id } }));
      setData(v);
      // Ekran "doğrulanıyor" yazısını çizsin diye motor bir sonraki karede çalışır.
      await new Promise((r) => setTimeout(r, 0));
      setResult(await verifyMatch(v, fixture.seedHash));
    } catch {
      setFailed(true);
    } finally {
      setRunning(false);
    }
  };

  const download = () => {
    if (!data) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `mac-${fixture.id}-dogrulama.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const allOk =
    result && [result.seed, result.input, result.forms, result.replay].every((x) => x !== false);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5" aria-hidden /> Bu maç adil mi?
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted">
          Maçın rastgeleliği maçtan önce özeti yayımlanan bir tohumdan (seed) gelir; kadrolar ve
          taktikler de kilit anında mühürlenir. Maçtan sonra açıklanan bilgilerle sonucu kendi
          tarayıcında denetleyebilirsin.
        </p>
        {!result && (
          <Button onClick={() => void run()} disabled={running}>
            <ShieldCheck aria-hidden /> {running ? "Doğrulanıyor…" : "Maçı doğrula"}
          </Button>
        )}
        {failed && (
          <p role="alert" className="text-danger">
            Doğrulama bilgisi alınamadı. Biraz sonra tekrar dene.
          </p>
        )}
        {result && (
          <div role="status" className="flex flex-col gap-2">
            <p className={allOk ? "font-semibold text-success" : "font-semibold text-danger"}>
              {allOk ? "Maç doğrulandı." : "Doğrulamada uyuşmazlık var!"}
            </p>
            <ul className="flex flex-col gap-1.5">
              <Line state={result.seed}>
                Tohum, maçtan önce yayımlanan özetle uyuşuyor (sonradan değiştirilmemiş).
              </Line>
              <Line state={result.input}>
                {result.input === null
                  ? "Girdi özeti yok (maç, girdi mühründen önce oynanmış)."
                  : "Kadrolar, taktikler ve ayarlar kilit anında mühürlenenle aynı."}
              </Line>
              <Line state={result.forms}>
                {result.forms === null
                  ? "Girdide günün formu yok."
                  : "Günün formları tohumdan türetilmiş; kimse elle değiştirmemiş."}
              </Line>
              <Line state={result.replay}>
                {result.engineMismatch
                  ? `${result.engineMismatch} Paketi indirip o sürümle komut satırından doğrula.`
                  : result.replay
                    ? `Maç yeniden oynatıldı, aynı sonuç çıktı: ${result.replayScore!.home}-${result.replayScore!.away}.`
                    : "Maç yeniden oynatıldı ama sonuç açıklananla aynı çıkmadı."}
              </Line>
            </ul>
          </div>
        )}
        {data && (
          <>
            <details className="rounded-md bg-surface-2 p-2 text-xs">
              <summary className="min-h-11 cursor-pointer content-center font-medium">
                Teknik ayrıntı
              </summary>
              <dl className="mt-1 grid gap-1 break-all">
                <dt className="text-muted">Tohum (seed)</dt>
                <dd>
                  <code>{data.seed}</code>
                </dd>
                <dt className="text-muted">Maçtan önce yayımlanan özet</dt>
                <dd>
                  <code>{fixture.seedHash}</code>
                </dd>
                <dt className="text-muted">Girdi özeti</dt>
                <dd>
                  <code>{data.inputHash ?? "—"}</code>
                </dd>
                <dt className="text-muted">Motor sürümü</dt>
                <dd>
                  <code>{data.engineVersion ?? "—"}</code>
                </dd>
              </dl>
              <p className="mt-2 text-muted">
                Komut satırından: <code>pnpm --filter @kagz/engine verify &lt;paket.json&gt;</code>
              </p>
            </details>
            <Button variant="outline" onClick={download}>
              <Download aria-hidden /> Doğrulama paketini indir
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
