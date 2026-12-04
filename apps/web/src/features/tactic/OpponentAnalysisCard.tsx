import {
  DEFAULT_TACTIC_OPTIONS,
  type Club,
  type OpponentAnalysis,
  type OpponentAnalysisMatch,
  type PlayerPublic,
  type TacticOptions,
} from "@kagz/shared";
import { ChevronDown } from "lucide-react";
import { RadarChart } from "@/features/player/AttributeRadar";
import { teamProfile, type RadarPoint } from "@/features/player/attribute-profile";
import { formatKickoff } from "@/lib/format";
import { INSTRUCTIONS } from "./InstructionsEditor";
import { TACTIC_OPTIONS } from "./TacticOptionsEditor";
import type { InstructionKey, OptionKey } from "./lineup-editor";

/**
 * Rakip analizi (GAME_DESIGN › Paket 1 ayrıntıları): sıradaki rakibin son 3 maçında formasyon,
 * skor ve talimatlar. Veriler maçtan sonra açıklanan girdiden gelir.
 */

/** Ölçekli talimatın kısa yazısı; dengeli (3) olan yazılmaz. */
function scaleNote(key: InstructionKey, v: number): string | null {
  const ins = INSTRUCTIONS.find((i) => i.key === key)!;
  if (v === 3) return null;
  // 1–5 ölçeği (3 dengeli); uçlarda ölçeğin adı da yazılır.
  const edge = v === 1 ? ins.low : v === 5 ? ins.high : null;
  return `${ins.label}: ${v}/5${edge ? ` (${edge.toLocaleLowerCase("tr")})` : ""}`;
}

/** Ayrıntılı talimatın yazısı; varsayılan olan yazılmaz. */
function optionNote(key: OptionKey, v: TacticOptions[OptionKey]): string | null {
  if (v === DEFAULT_TACTIC_OPTIONS[key]) return null;
  const opt = TACTIC_OPTIONS.find((o) => o.key === key)!;
  const choice = (opt.choices as readonly { value: unknown; label: string }[]).find(
    (c) => c.value === v,
  );
  return `${opt.label}: ${choice?.label ?? String(v)}`;
}

/** Bir maçta öne çıkan talimatlar (dengeli / varsayılan olanlar hariç). */
export function matchNotes(m: OpponentAnalysisMatch): string[] {
  const notes: string[] = [];
  for (const ins of INSTRUCTIONS) {
    const n = scaleNote(ins.key, m.instructions[ins.key]);
    if (n) notes.push(n);
  }
  for (const o of TACTIC_OPTIONS) {
    const n = optionNote(o.key, m.instructions[o.key] ?? DEFAULT_TACTIC_OPTIONS[o.key]);
    if (n) notes.push(n);
  }
  return notes;
}

/** Özet: en sık formasyon ve bütün maçlarda aynı kalan öne çıkan talimatlar. */
export function analysisSummary(a: OpponentAnalysis): {
  formation: string;
  formationCount: number;
  constant: string[];
} | null {
  if (a.matches.length === 0) return null;
  const counts = new Map<string, number>();
  for (const m of a.matches) counts.set(m.formation, (counts.get(m.formation) ?? 0) + 1);
  const [formation, formationCount] = [...counts].sort((x, y) => y[1] - x[1])[0]!;
  const lists = a.matches.map(matchNotes);
  const constant = lists[0]!.filter((n) => lists.every((l) => l.includes(n)));
  return { formation, formationCount, constant };
}

/** Rakip için sayılan saha oyuncusu: dizilimi bilinmediğinden en yüksek MY'li 10 kişi. */
export const OPPONENT_FIELD_PLAYERS = 10;

export interface TeamComparison {
  mine: RadarPoint[];
  theirs: RadarPoint[];
}

/**
 * Takım altıgeni karşılaştırması: senin dizilimindeki saha oyuncuları ile rakibin en güçlü
 * (MY'ye göre) 10 saha oyuncusu. Rakibin dizilimi maçtan önce gizli olduğundan tahmindir.
 */
export function teamComparison(
  myLineup: readonly Pick<PlayerPublic, "position" | "attributes">[],
  opponentSquad: readonly Pick<PlayerPublic, "position" | "attributes" | "currentAbility">[],
): TeamComparison | null {
  const strongest = opponentSquad
    .filter((p) => p.position !== "GK")
    .sort((a, b) => b.currentAbility - a.currentAbility)
    .slice(0, OPPONENT_FIELD_PLAYERS);
  const mine = teamProfile(myLineup);
  const theirs = teamProfile(strongest);
  return mine && theirs ? { mine, theirs } : null;
}

function TeamRadar({ teams, opponent }: { teams: TeamComparison; opponent: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="font-semibold">Takım altıgeni</p>
      <RadarChart a={teams.mine} b={teams.theirs} label="Takım altıgeni" />
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted">
        <li className="flex items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-full bg-home" aria-hidden />
          Senin dizilimin
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-2 shrink-0 rounded-full bg-away" aria-hidden />
          {opponent} (en güçlü {OPPONENT_FIELD_PLAYERS})
        </li>
      </ul>
      <p className="text-xs text-muted">
        Saha oyuncularının ortalaması, kaleciler hariç. Rakibin dizilimi maçtan önce gizli olduğu
        için MY'si en yüksek {OPPONENT_FIELD_PLAYERS} saha oyuncusu sayılır.
      </p>
    </div>
  );
}

function resultLetter(m: OpponentAnalysisMatch) {
  if (m.score.for > m.score.against)
    return { text: "G", label: "galibiyet", cls: "bg-success/20 text-success" };
  if (m.score.for < m.score.against)
    return { text: "M", label: "mağlubiyet", cls: "bg-danger/20 text-danger" };
  return { text: "B", label: "beraberlik", cls: "bg-surface-2 text-muted" };
}

export function OpponentAnalysisCard({
  analysis,
  clubs,
  teams,
}: {
  analysis: OpponentAnalysis | null;
  clubs: Club[] | undefined;
  /** Takım altıgeni (rakip kadrosu yüklenince). */
  teams?: TeamComparison | null;
}) {
  if (!analysis) return null;
  const name = (id: string) => clubs?.find((c) => c.id === id)?.name ?? "?";
  const opponent = name(analysis.opponentClubId);
  const summary = analysisSummary(analysis);
  const n = analysis.matches.length;

  return (
    <section aria-label="Rakip analizi" className="rounded-lg border border-border bg-surface">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 p-3 [&::-webkit-details-marker]:hidden">
          <span className="flex-1">
            <span className="block font-semibold">Rakip analizi</span>
            <span className="block text-xs text-muted">
              {n === 0
                ? `${opponent} bu sezon henüz maç oynamadı.`
                : `${opponent}: son ${n} maç${summary ? ` · çoğunlukla ${summary.formation}` : ""}`}
            </span>
          </span>
          <ChevronDown
            className="size-4 text-muted transition-transform group-open:rotate-180"
            aria-hidden
          />
        </summary>
        {(n > 0 || teams) && (
          <div className="flex flex-col gap-3 border-t border-border p-3 text-sm">
            {teams && <TeamRadar teams={teams} opponent={opponent} />}
            {summary && (
              <p className="rounded-md bg-surface-2 px-3 py-2">
                Son {n} maçta {summary.formationCount} kez <b>{summary.formation}</b> oynadı.
                {summary.constant.length > 0 && <> Her maçta: {summary.constant.join(", ")}.</>}
              </p>
            )}
            {n > 0 && (
              <ul className="flex flex-col gap-3">
                {analysis.matches.map((m) => {
                  const r = resultLetter(m);
                  const notes = matchNotes(m);
                  return (
                    <li key={m.fixtureId} className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`grid size-6 shrink-0 place-items-center rounded text-xs font-bold ${r.cls}`}
                          aria-label={r.label}
                        >
                          {r.text}
                        </span>
                        <span className="font-display font-bold tabular-nums">
                          {m.score.for}–{m.score.against}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {m.home ? "İç sahada" : "Deplasmanda"} {name(m.againstClubId)} ile
                        </span>
                        <span className="shrink-0 font-semibold">{m.formation}</span>
                      </div>
                      <p className="text-xs text-muted">
                        {formatKickoff(m.playedAt)} ·{" "}
                        {notes.length ? notes.join(" · ") : "Bütün talimatlar dengeli."}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
            {n > 0 && (
              <p className="text-xs text-muted">
                Bu bilgiler maçlardan sonra doğrulama için herkese açılan girdilerden gelir.
              </p>
            )}
          </div>
        )}
      </details>
    </section>
  );
}
