import type { LiveTacticOrder, Side } from "@kagz/shared";
import { makeSubstitution } from "./actions";
import { emit, orderMinute, refreshMarking, type MatchContext } from "./context";
import { MODEL } from "./model";
import type { PersonalStyle } from "./play-style";
import { noteTactic } from "./tactic-log";
import { applyShape, liveShape, retune, setInstructions } from "./team";

/**
 * Canlı taktik değişikliği (GAME_DESIGN › Canlı taktik değişikliği).
 *
 * Emirler dakika sınırında, sırayla uygulanır: maç saati `minute × 60`'a varınca. 45. dakikanın
 * emirleri devre arasında uygulanır (ilk yarının eklenen süresinde beklerler; `orderMinute`).
 * Emrin uygulanması rastgele sayı çekmez; böylece emrin dakikasından önceki her şey emirsiz
 * maçla birebir aynıdır. Geçersiz parçalar (sahada olmayan oyuncu, kullanılmış yedek, biten hak,
 * bozuk diziliş) sessizce yok sayılır: sunucu emri gönderilirken zaten denetler; motor yalnızca
 * deterministik kalır.
 */
export class LiveOrderQueue {
  private readonly orders: readonly LiveTacticOrder[];
  private next = 0;

  constructor(orders: readonly LiveTacticOrder[]) {
    // Dakikaya göre kararlı sıralama: aynı dakikada verilme sırası korunur.
    this.orders = orders
      .map((o, i) => ({ o, i }))
      .sort((a, b) => a.o.minute - b.o.minute || a.i - b.i)
      .map((x) => x.o);
  }

  /**
   * `side`'ın dakikası gelmiş ama henüz uygulanmamış emri var mı. Emirler adım aralarında uygulanır;
   * adımın içinde değişen skorda senaryo emrin önüne geçmesin (`actions.ts` › `updateScenarios`).
   */
  due(c: MatchContext, side: Side): boolean {
    const minute = orderMinute(c, Math.floor(c.t / 60));
    for (let i = this.next; i < this.orders.length && this.orders[i]!.minute <= minute; i++) {
      if (this.orders[i]!.side === side) return true;
    }
    return false;
  }

  /** Dakikası gelmiş bütün emirleri uygular; devre arasında `minute` 45 verilir. */
  apply(c: MatchContext, minute = orderMinute(c)): void {
    while (this.next < this.orders.length && this.orders[this.next]!.minute <= minute) {
      applyOrder(c, this.orders[this.next++]!);
    }
  }
}

function applyOrder(c: MatchContext, order: LiveTacticOrder): void {
  const team = c.teams[order.side];
  if (order.managerWatching !== undefined) team.watched = order.managerWatching;
  const { change } = order;
  if (!change) return;
  // Senaryolar kapanır; o an geçerli olan (senaryonunki dahil) taktik yeni taktiğin temelidir.
  team.live = true;
  team.scenario = "base";

  const onPitch = (k: number) => team.sentOffAt[k] === Infinity;
  for (const sub of change.substitutions ?? []) {
    if (team.subsUsed >= MODEL.substitutions.max) break;
    const slot = team.players.findIndex((p, k) => p.id === sub.outPlayerId && onPitch(k));
    const b = team.bench.findIndex((p, k) => p.id === sub.inPlayerId && !team.benchUsed[k]);
    if (slot >= 0 && b >= 0) makeSubstitution(c, team, slot, b);
  }

  let reshaped = false;
  if (change.shape) {
    const shape = liveShape(team, change.shape.formation, change.shape.lineup, order.unfamiliarity);
    if (shape) {
      applyShape(team, shape);
      c.shapeChanges.push({ t: c.t, side: team.side, shape });
      reshaped = true;
    }
  }

  if (change.playerInstructions) {
    let free = false;
    const personal: (PersonalStyle | undefined)[] = team.players.map((p, k) => {
      if (k === 0 || !onPitch(k)) return undefined;
      const found = change.playerInstructions!.find((x) => x.playerId === p.id);
      if (!found) return undefined;
      const { playerId: _id, ...rest } = found;
      // Takımda en fazla bir serbest dolaşan oyuncu: fazlası yok sayılır.
      if (rest.freeRole) {
        if (free) delete rest.freeRole;
        free = true;
      }
      return Object.keys(rest).length > 0 ? rest : undefined;
    });
    team.personal = personal;
    team.personalOwners = [...team.players];
    c.personalChanges.push({ t: c.t, side: team.side, personal });
  }

  if (change.instructions) {
    // Talimatlar değişince roller, kondisyon kaybı ve yerleşim de yeniden hesaplanır.
    setInstructions(team, change.instructions);
    c.insChanges.push({ t: c.t, side: team.side, ins: change.instructions });
  } else {
    retune(team);
  }
  if (reshaped) {
    refreshMarking(c);
    // Yalnızca sahada görünen değişiklik olay olarak yazılır; talimatlar rakipten gizli kalır.
    emit(c, "tacticChange", team.side, null);
  }
  noteTactic(c, team);
}
