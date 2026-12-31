import type { softwareLook } from "./software-look";
import { openingPose, LINEUP_AT } from "./opening-trial";
import { printSponsor } from "./sponsor-print";
import type { Interview } from "./interview";
import { pitchInterview } from "./pitch-interview";
import { reviewAt, visitMonitor } from "./var-review";
import { reviewMonitor } from "./var-monitor";
import { entranceRank, entranceStep, EXIT_SECONDS } from "./entrance-motion";
import { CHEER_SECONDS, fansCheer, mateCheer } from "./cheer";
import { backOff, ontoPost } from "./off-frame";
import { tipToCorner } from "./placement";
import { setActs, setBall } from "./set-play";
import { playingCarrier, signals } from "./intent";
import { fieldScale, ResolutionPace } from "./resolution";
import { daylight, kitDaylight, projectedShadows } from "./daylight";
import { setWetTurf, type Loft } from "./cross-kinds";
import { contactClock, type DrivenShot } from "./strike";
import { upcomingStep } from "./gait";
import { upperTier, supporterFlags } from "./upper-tier";
import { renderPortrait } from "./portrait";
import { frameGoal, goalMoment } from "./goal-moment";
import { apart, lyingFoul, ROOM } from "./apart";
import { replayView, type ReplayCamera } from "./replays";
import { stride } from "./stride";
import { ballInNet, frameKnock, goalMesh, netImpact, overRoof, type Knock } from "./goal";
import { contactShadows, perimeter } from "./pitch-details";
import { BALL_R, createBall } from "./ball";
import { createBallFx } from "./ball-fx";
import { recentImpacts, squashAt } from "./ball-impacts";
import type { Movement } from "./spacing";
import { clearBoots, passSteps } from "./ground-pass";
import { passHop } from "./pass-kinds";
import { IMPACT } from "./strike";
import { defenceGuards } from "./defence";
import { groundPlay, type planDuels } from "./duels";
import type { PositionFrame, Side, MatchLineups, ConditionSample } from "@kagz/shared";
import type { Mascots } from "./mascot-context";
import * as THREE from "three";
import type { GoalAssets } from "./assets";
import { ACTION_LEAD, shotPosition, toWorld, type ClipAction } from "./clip";
import { capsuleRig, keeperKits, type Kit, modelRig, type PlayerRig } from "./players";
import { setClothQuality } from "./appearance";
import { crowdMood } from "./crowd-mood";
import { upperCrowd } from "./upper-crowd";
import { buildStands, ROW_DEPTH, ROW_RISE, SIDE_GAP } from "./stands";
import { crowdShow } from "./crowd-show";
import { applyAtmosphere, CLEAR, type Atmosphere } from "./atmosphere";
import { createBroadcastLook, type BroadcastLook, type GradeSettings } from "./broadcast-look";
import { trackOf, type PlayFrame } from "./play-track";
import { runOff } from "./shot-kinds";
import { spillHeight } from "./spill";
import { refereeAt, refereeRig } from "./referee";
import { BENCH_OPENING, BENCH_X, benchSeats, dugouts } from "./bench";
import { moodAt } from "./finale";
import { shownPlayer } from "./swaps";
import { touchline } from "./touchline";
import { createTurf } from "./turf";
import { turfMarks } from "./turf-marks";
import { attackZoom, EDGE_SHOTS, shotAt, shotView, withMascots, type Shot } from "./director";
import { mascotRig, type MascotRig } from "./mascot";
import { mirrorFrame } from "../match/replay";
import {
  createPace,
  gpuName,
  LEVELS,
  LOWEST,
  replayScale,
  saveLevel,
  savedLevel,
  startLevel,
  type Quality,
} from "./quality";

/**
 * 3D gol sahnesi (Three.js). Yalnızca 3D tekrar açılınca yüklenir. Stadyum panorama (HDRI'nin
 * ton eşlenmiş hâli), çim dokulu saha, forma renginde iskeletli oyuncular (model yüklenemezse
 * kapsül); golü atan oyuncunun altında sarı halka. Kodla çizilen tribün ve seyirci (`stands.ts`),
 * golde seyirci zıplar. Kamera hazır açılardan biriyle topu izler.
 */

export const CAMERA_MODES = ["broadcast", "behindGoal", "shooter", "player", "close"] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

export interface SceneOptions {
  continuous?: boolean;
  preciseFeet?: boolean;
  teamNames?: { home?: string; away?: string };
  lowPower?: boolean;
  /** Gol tekrarının kalite kademesini sabitler (ölçüm için); verilmezse cihaza göre. */
  level?: number;
  /** Gece ve yağmur (match-weather.ts). Verilmezse açık gündüz. */
  atmosphere?: Atmosphere;
  home: Kit;
  away: Kit;
  /** Hücum edilen kalenin x'i (motor birimi). */
  goalX: number;
  scorer: { side: Side; slot: number } | null;
  /** Tekrardaki oyuncu hareketleri (vuruş, kafa, uçuş…). */
  actions: ClipAction[];
  /** İlk karedeki oyuncu kimlikleri ve forma numaraları. */
  lineup?: MatchLineups;
  /** Kulüplerin seçtiği maskotlar: saha kenarında dururlar (mascot.ts). */
  mascots?: Mascots;
  /** Seyircinin zıpladığı an (golün maç saati); kavga tekrarında yok. */
  cheerT?: number | null;
}

export interface RenderState {
  interview?: Interview;
  frame: PositionFrame;
  /** Maç saati (sn): animasyonlar buna bağlı. */
  t: number;
  ballHeight: number;
  contacts?: ReturnType<typeof planDuels>;
  movement?: Movement;
  swapped?: boolean;
  mode: CameraMode | "wide" | "stand" | "homeBench" | "awayBench";
  live?: {
    carrier: { side: Side; slot: number } | null;
    lineups: MatchLineups | null;
    sentOff: ReadonlySet<string>;
    condition?: ConditionSample | null;
    cheerT: number | null;
    /** Son golü atan takım: konfeti onun tribününden atılır. */
    cheerSide?: Side | null;
  };
  /** Kamera ve oyuncular yumuşatmadan yerine geçer (ilk kare, baştan oynatma). */
  snap?: boolean;
  cameraCut?: boolean;
  boots?: boolean;
  /** Maç içi ağır çekim tekrar (replays.ts): kamera bu açıdan bakar, yönetmen planları susar. */
  replay?: ReplayCamera;
  walkout?: number;
  ceremony?: boolean;
}

export interface GoalScene {
  render(state: RenderState): void;
  portrait?(side: Side, slot: number): string | undefined;
  pick(x: number, y: number): { side: Side; slot: number } | null;
  resize(width: number, height: number): void;
  dispose(): void;
}

// Kramponun kabuğunu yatay düzlemde top yarıçapı kadar genişlet.
// Top merkezini yalnızca iç içe geçmişse en yakın çıkışa kaydır.
export function bootClearance() {
  const point = new THREE.Vector3();
  const correction = new THREE.Vector3();
  const axis = new THREE.Vector3();
  let best = 0;
  return {
    reset() {
      best = 0;
    },
    check(shoe: THREE.Mesh, ball: THREE.Vector3) {
      shoe.updateWorldMatrix(true, false);
      const geometry = shoe.geometry;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const sphere = geometry.boundingSphere!;
      point.copy(sphere.center).applyMatrix4(shoe.matrixWorld);
      const scale = shoe.matrixWorld.getMaxScaleOnAxis();
      if (point.distanceTo(ball) > BALL_R + sphere.radius * scale) return;
      axis.subVectors(ball, point).setY(0);
      if (axis.lengthSq() < 1e-8) return;
      axis.normalize();
      const verts = geometry.getAttribute("position");
      let distance = 0;
      for (let i = 0; i < verts.count; i++) {
        point.fromBufferAttribute(verts, i).applyMatrix4(shoe.matrixWorld).sub(ball);
        const along = point.dot(axis);
        const room = BALL_R ** 2 - point.lengthSq();
        if (room <= 0) continue;
        distance = Math.max(distance, along + Math.sqrt(room + along ** 2));
      }
      if (distance > best) {
        best = distance;
        correction.copy(axis);
      }
    },
    apply(ball: THREE.Vector3) {
      if (best > 0) ball.addScaledVector(correction, Math.min(0.105, best));
    },
  };
}

const PITCH_L = 105;
/** Kale arkası kamerası: kale çizgisinin kaç metre gerisinde ve kaç metre yüksekte. */
// Filenin hemen arkasında: kadrajın altını boş zemin değil kale doldurur (Burak, 2026-12-22).
const BEHIND_GOAL_DISTANCE = 12.5;
const BEHIND_GOAL_HEIGHT = 6.4;
/** Kameranın dikey görüş açısı (derece) ve kadrajın tasarlandığı en-boy oranı. */
const BASE_FOV = 40;
const BASE_ASPECT = 16 / 9;
/** Çok geniş tuvalde de açı bundan dar olmaz: top çevresinden fazlası kadraj dışında kalmasın. */
const MIN_BROADCAST_FOV = 20;

/**
 * Yayın kamerasının dikey görüş açısı. Kadraj 16:9 için tasarlandı; tuval daha genişse (telefonda
 * yatay sahne 3:1'i geçer) yatay görüş 16:9'daki kadar kalır, dikey açı daralır. Böylece geniş
 * ve alçak tuvalde sahanın tamamı yerine topun çevresi görünür ve oyuncular büyür: 774×236
 * tuvalde oyuncu boyu ~20 px'ten ~36 px'e çıkar (arayüz incelemesi, madde 22).
 */
export function broadcastFov(aspect: number): number {
  if (!(aspect > BASE_ASPECT)) return BASE_FOV;
  const halfWidth = Math.tan((BASE_FOV / 2) * (Math.PI / 180)) * BASE_ASPECT;
  const fov = 2 * Math.atan(halfWidth / aspect) * (180 / Math.PI);
  return Math.max(MIN_BROADCAST_FOV, fov);
}

export { fieldScale };
/**
 * Yayın kamerasının topa uzaklık katsayısı (Burak, 2026-12-22: 22 oyuncudan 4'ü görünüyordu).
 * Yüksek tuvalde geri çekilir, oyuncular yine ekran yüksekliğinin en az %7'si kalır. Alçak telefon tuvalinde yer
 * olmadığı için katsayı 1'e yakındır; dar (dikey, kare) tuvalde yanlar kesilmesin diye artar.
 */
export function broadcastZoom(width: number, height: number): number {
  const room = THREE.MathUtils.smoothstep(height, 230, 520);
  const narrow = THREE.MathUtils.clamp(BASE_ASPECT / Math.max(0.1, width / height), 1, 1.7);
  return (1.1 + 0.75 * room) * Math.sqrt(narrow);
}

const SLOW_REPLAY_MS = 30;
/** Tam maçta saat gerçek zamandan bu kadar hızlı akar: jestler buna bölünür. */
const LIVE_PACE = 2.6;
/** Kesilen yakın planlar (director.ts): topu süreni gösteren halka gereksiz. */
const NEAR_SHOTS: ReadonlySet<Shot["kind"]> = new Set([
  "player",
  "party",
  "foul",
  "sub",
  "coach",
  "care",
  "flag",
  "mascot",
]);

// Ayakta kontrollü topta yaklaş, uzun pas ve şutta koridoru aç.
export function broadcastDistance(speed: number, separation: number, height: number) {
  const flight = Math.max(
    THREE.MathUtils.smoothstep(speed, 6, 19),
    THREE.MathUtils.smoothstep(separation, 1.5, 7),
    THREE.MathUtils.smoothstep(height, 0.35, 2.3),
  );
  return THREE.MathUtils.lerp(0.8, 1.05, flight);
}

/** Zemin (çim) genişliği; ötesinde panoramanın tribünleri görünür. */
const GROUND = 400;

export function createGoalScene(
  canvas: HTMLCanvasElement,
  opts: SceneOptions,
  assets: GoalAssets = { player: null, stadium: null, grass: null },
  software?: typeof softwareLook,
): GoalScene {
  if (software) opts = { ...opts, lowPower: true, level: LEVELS.length - 1 };
  // Tam maçta doğrudan çizim, kenar yumuşatma donanımda (MSAA). Tekrarda görüntü işleme zinciri
  // kendi hedefine çizer (broadcast-look.ts), kademesi cihaza göre (quality.ts).
  const renderer = software
    ? null
    : new THREE.WebGLRenderer({ canvas, antialias: !!opts.continuous });
  const gpu = renderer ? gpuName(renderer.getContext()) : "";
  let level = opts.continuous
    ? 0
    : (opts.level ??
      savedLevel(gpu) ??
      startLevel(gpu, window.matchMedia?.("(pointer: coarse)")?.matches ?? false));
  const quality = (): Quality => LEVELS[level]!;
  if (renderer) {
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, opts.continuous ? 1.35 : opts.lowPower ? 1 : 2),
    );
    renderer.shadowMap.enabled = !opts.lowPower;
    renderer.shadowMap.type =
      !opts.continuous && level === 0 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    // Tam maçta nötr ton eşleme: ACES çimi koyulaştırıp soluklaştırıyordu; renkler canlı kalsın.
    // Gol tekrarı görüntü işlemesiyle ACES'e göre ayarlı (broadcast-look.ts).
    renderer.toneMapping = opts.continuous ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
  }

  const scene = new THREE.Scene();
  let envMap: THREE.WebGLRenderTarget | null = null;
  // Tam maçta 4K panoramadan pahalı bir küp yansıma haritası üretme.
  // Arka planı kamerayı izleyen tek bir küreye kapla.
  let sky: THREE.Mesh | undefined;
  if (assets.stadium && opts.continuous) {
    assets.stadium.colorSpace = THREE.SRGBColorSpace;
    const dome = new THREE.SphereGeometry(400, 48, 24);
    dome.scale(-1, 1, 1);
    sky = new THREE.Mesh(
      dome,
      new THREE.MeshBasicMaterial({ map: assets.stadium, depthWrite: false, toneMapped: false }),
    );
    sky.renderOrder = -1;
    scene.add(sky);
  } else if (assets.stadium && renderer) {
    // Panorama hem arka plan hem ışık (yansıma) kaynağı.
    const pano = assets.stadium;
    pano.mapping = THREE.EquirectangularReflectionMapping;
    pano.colorSpace = THREE.SRGBColorSpace;
    scene.background = pano;
    const pmrem = new THREE.PMREMGenerator(renderer);
    envMap = pmrem.fromEquirectangular(pano);
    pmrem.dispose();
    scene.environment = envMap.texture;
    scene.environmentIntensity = 0.6;
  } else {
    scene.background = new THREE.Color(0x0b1220);
    scene.fog = new THREE.Fog(0x0b1220, 90, 180);
  }
  const hemi = new THREE.HemisphereLight(0xe2f4ff, 0xb6b7a9, envMap ? 0.94 : 1.72);
  scene.add(hemi);
  const rim = new THREE.DirectionalLight(0xe1f4ff, 1.18);
  rim.position.set(22, 16, -38);
  scene.add(rim);
  const sun = new THREE.DirectionalLight(0xfff1db, 2.55);
  sun.shadow.normalBias = 0.017;
  sun.shadow.bias = -0.00022;
  const sunOffset = new THREE.Vector3(-48.5, 50, 33.5);
  sun.position.copy(sunOffset);
  sun.castShadow = !opts.lowPower;
  sun.shadow.mapSize.setScalar(opts.continuous ? 1536 : quality().shadowSize);
  sun.shadow.radius = 1.65;
  scene.add(sun, sun.target);
  function followLight(bx: number, bz: number, mode: RenderState["mode"]) {
    if (opts.lowPower) return;
    const close = mode === "close" || mode === "shooter" || mode === "player";
    const wide = mode === "wide";
    const r = wide ? 65 : close ? 13 : 34;
    const view = sun.shadow.camera;
    if (view.right !== r) {
      Object.assign(view, { left: -r, right: r, top: r, bottom: -r, far: 160 });
      view.updateProjectionMatrix();
    }
    sun.target.position.set(wide ? 0 : bx, 0, wide ? 0 : bz);
    sun.position.copy(sunOffset).add(sun.target.position);
  }

  // Saha çevresi geniş: kale arkası kamerasının önü boş kalmasın.
  const turf = createTurf(GROUND, {
    lowPower: !!opts.lowPower,
    maxTexture: renderer?.capabilities.maxTextureSize ?? 1024,
    blades: opts.lowPower ? 16000 : 160000,
  });
  const { ground } = turf;
  scene.add(ground);
  const shadows = contactShadows();
  const marked = turfMarks();
  scene.add(marked.mesh);
  const leftGoal = goalMesh(-PITCH_L / 2, opts.lowPower),
    rightGoal = goalMesh(PITCH_L / 2, opts.lowPower);
  scene.add(
    shadows.mesh,
    perimeter(opts.teamNames, opts.continuous ? BENCH_OPENING : 0),
    leftGoal,
    rightGoal,
  );
  if (opts.continuous) scene.add(dugouts(opts.home, opts.away));
  // Tam maçta kale arkası kamerası yok, taraftarlar panoya yakın oturabilir.
  const endGap = opts.continuous ? 10.5 : undefined;
  // Kulübede oturan yedekler seyirciyle birlikte çizilir.
  const benched = opts.continuous
    ? benchSeats().map(({ x, z, side, seed }) => ({
        sector: side === "home" ? 90 : 91,
        x,
        y: 0.12,
        z,
        yaw: ((seed % 3) - 1) * 0.22,
        fan: side,
        phase: (seed * 1.7) % (Math.PI * 2),
        sit: 2 as const,
        shirt: opts[side].primary,
      }))
    : [];
  const stands = buildStands(opts.home, opts.away, opts.lowPower, endGap, benched);
  const flags = supporterFlags(opts.home, opts.away, endGap);
  const upper = upperTier(
    opts.home,
    opts.away,
    opts.teamNames,
    endGap,
    opts.lowPower,
    !!opts.lowPower,
  );
  scene.add(stands.group, upper, flags.mesh);
  // Telefonda üst tribün dokuya boyalı kalır; güçlü cihazda her koltukta bir taraftar resmi.
  const above =
    !renderer || opts.lowPower ? null : upperCrowd(renderer, opts.home, opts.away, endGap);
  if (above) scene.add(above.group);
  // Tribün şovu: koreografi, meşale, golde konfeti (crowd-show.ts).
  const show = crowdShow({
    home: opts.home,
    away: opts.away,
    teamNames: opts.teamNames,
    endGap,
    lowPower: opts.lowPower,
  });
  scene.add(show.group);

  setClothQuality(!!opts.lowPower);
  opts = { ...opts, home: printSponsor(opts.home), away: printSponsor(opts.away) };
  const keepers = keeperKits(opts.home, opts.away);
  keepers.home.sponsorMap = opts.home.sponsorMap;
  keepers.away.sponsorMap = opts.away.sponsorMap;
  const makeTeam = (side: Side): PlayerRig[] =>
    Array.from({ length: 11 }, (_, slot) => {
      const kit = slot === 0 ? keepers[side] : opts[side];
      return assets.player
        ? modelRig(scene, assets.player, {
            side,
            slot,
            kit,
            actions: opts.actions,
            preciseFeet: opts.preciseFeet,
            shirtNumber: opts.lineup?.[side][slot]?.shirtNumber ?? undefined,
            playerId: opts.lineup?.[side][slot]?.playerId,
            position: opts.lineup?.[side][slot]?.position,
          })
        : capsuleRig(scene, kit);
    });
  const teams = { home: makeTeam("home"), away: makeTeam("away") };

  const pitchStart = scene.children.length;
  const edge =
    assets.player && opts.continuous && !software
      ? touchline(scene, assets.player, opts, !!opts.lowPower)
      : null;
  const mascots: Partial<Record<Side, MascotRig>> = {};
  for (const side of ["home", "away"] as const) {
    const mascot = opts.mascots?.[side];
    if (!mascot) continue;
    const rig = mascotRig(side, opts[side], mascot, !!opts.lowPower);
    mascots[side] = rig;
    scene.add(rig.group);
  }
  const hasMascot = { home: !!mascots.home, away: !!mascots.away };
  let planned: readonly Shot[] | undefined;
  let shots: Shot[] = [];
  let monitor: ReturnType<typeof reviewMonitor> | undefined;
  const referee = assets.player ? refereeRig(scene, assets.player, opts.home, opts.away) : null;

  const touchlineObjects = scene.children.slice(pitchStart);
  const bodies = [...teams.home, ...teams.away].map((rig) => rig.group);
  if (referee) bodies.push(referee.rig.group);
  if (edge) bodies.push(...edge.groups);
  bodies.forEach(kitDaylight);
  // Gece maçında dört projektörden dört gölge. Masaüstünde ikisi gölge haritasından gelir, gölgesiz
  // iki dolgu projektörünün gölgesi yere yansıtılır; telefonda dördü de yansıtılır.
  const projected = opts.lowPower
    ? opts.atmosphere?.night
      ? projectedShadows(
          bodies,
          [
            [0.62, -0.47],
            [-0.62, -0.47],
            [0.62, 0.47],
            [-0.62, 0.47],
          ],
          0.24,
        )
      : projectedShadows(bodies)
    : opts.atmosphere?.night
      ? projectedShadows(
          bodies,
          [
            [-0.94, -0.71],
            [0.94, 0.71],
          ],
          0.27,
        )
      : null;
  if (projected) scene.add(projected.mesh);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.48, 0.498, 56),
    new THREE.MeshBasicMaterial({
      color: 0xfde06e,
      transparent: true,
      opacity: 0.54,
      side: THREE.DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  ring.visible = opts.scorer !== null;
  scene.add(ring);

  const ball = createBall();
  daylight(ball.mesh.material);
  const guarding = defenceGuards();
  const contactPoint = new THREE.Vector3();
  const clearTouch = bootClearance();
  // Yalnız krampon düzeltmesi sınırlanır. Serbest uçuş, kaleci ve sarma
  // anında geçmiş düzeltme kullanılmaz.
  const bootDelta = new THREE.Vector3(),
    lastBootDelta = new THREE.Vector3();
  const gazePoint = new THREE.Vector3();
  const shadowPoint = new THREE.Vector3();

  setWetTurf(!!opts.atmosphere?.rain);
  const ballFx = createBallFx();
  const ballSpeed = new THREE.Vector3();
  const ballBefore = new THREE.Vector3();
  const ballPress = new THREE.Vector3();
  scene.add(ball.mesh, ballFx.group);

  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const bounds = new THREE.Sphere(new THREE.Vector3(), 3.5);
  const camera = new THREE.PerspectiveCamera(BASE_FOV, BASE_ASPECT, 0.1, 1000);
  // Zincir kademe değişince yeniden kurulur; renk ayarı (gece, yağmur) korunur.
  const grade: GradeSettings = {};
  const buildLook = () => {
    if (software)
      return software(
        canvas,
        camera,
        opts,
        teams,
        keepers,
        referee?.rig.group,
        ball.mesh,
        [leftGoal, rightGoal],
        turf.maps,
      );
    if (!renderer) throw Error("3D");
    return createBroadcastLook(renderer, scene, camera, opts.continuous ? null : quality(), [
      stands.group,
      upper,
      flags.mesh,
      show.group,
      ...(above ? [above.group] : []),
    ]);
  };
  let chain = buildLook();
  const look: BroadcastLook = {
    setGrade(g) {
      Object.assign(grade, g);
      chain.setGrade(g);
    },
    render: () => chain.render(),
    setSize: (w, h) => chain.setSize(w, h),
    dispose: () => chain.dispose(),
  };
  // Gece ve yağmur (atmosphere.ts, 2026-12-21).
  const weather = applyAtmosphere(opts.atmosphere ?? CLEAR, {
    scene,
    look,
    sun,
    sunOffset,
    hemi,
    rim,
    ground: ground.material,
    sky,
    stands: [stands.group, upper, flags.mesh, ...(above ? [above.group] : [])],
    endGap,
    lowPower: !!opts.lowPower,
    shadows: !opts.lowPower,
    shadowSize: 2048,
    secondShadow: opts.continuous ? !opts.lowPower : quality().secondShadow,
  });
  const camPos = new THREE.Vector3(0, 30, 60);
  const camLook = new THREE.Vector3();
  /** Kameranın gerçekten baktığı yer: şut anında kaleye çekilir (goal-moment.ts). */
  const aim = new THREE.Vector3();
  const previousBall = new THREE.Vector2();
  /** Yayında şu an kesilen plan (director.ts). */
  let onAir: Shot | undefined;
  /** Gövdede en son görünen oyuncu (değişiklikte yeni oyuncu kenardan başlar). */
  const shown = new Map<PlayerRig, string>();
  const lead = new THREE.Vector2();
  const [goalWorldX] = toWorld(opts.goalX, 0);
  const dir = goalWorldX > 0 ? 1 : -1;

  const target = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  // Otomatik kalite (tam maç): yavaş cihazda çözünürlük adım adım iner, hızlıda keskin kalır.
  const size = { width: 1, height: 1 };
  const goalDirection = new THREE.Vector2();
  const ballDirection = new THREE.Vector2();
  const shotDirection = new THREE.Vector3();
  const pace = new ResolutionPace();
  const low = !!opts.lowPower;
  let maxStep = 0;
  function scale(step: number) {
    return fieldScale(size.width, size.height, window.devicePixelRatio || 1, low, step);
  }
  function measurePace() {
    if (document.hidden) {
      pace.reset();
      return;
    }
    if (!renderer || !maxStep || !pace.sample(performance.now(), low, maxStep)) return;
    // Canlı yayın doğrudan tuvale çizilir. İki kez tampon ayırma.
    renderer.setDrawingBufferSize(size.width, size.height, scale(pace.step));
  }
  const replayPace = createPace(SLOW_REPLAY_MS, 40, 12);
  const scaleNow = () =>
    replayScale(size.width, size.height, window.devicePixelRatio || 1, quality());
  function lowerQuality() {
    if (!renderer || opts.level !== undefined || level >= LOWEST) return;
    level++;
    saveLevel(gpu, level);
    chain.dispose();
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    sun.shadow.mapSize.setScalar(quality().shadowSize);
    weather.setFullLights(quality().secondShadow);
    renderer.setPixelRatio(scaleNow());
    renderer.setSize(size.width, size.height, false);
    chain = buildLook();
    chain.setGrade(grade);
    chain.setSize(size.width, size.height);
  }
  /**
   * Golden sonra en yakın üç takım arkadaşı golcüye koşar, çevresinde toplanıp sevinir
   * (Burak, 2026-12-21). Kimin koşacağı golün anındaki uzaklıktan bir kez seçilir.
   */
  let gatherers: { side: Side; slot: number; angle: number }[] | null = null;
  function celebrationGather(frame: PositionFrame, t: number) {
    const scorer = opts.scorer;
    const cheerT = opts.cheerT ?? null;
    if (opts.continuous || !scorer || cheerT === null || t < cheerT) return null;
    if (
      opts.actions.some(
        (a) =>
          a.kind === "celebrate" &&
          a.cheer === "rally" &&
          a.slot === scorer.slot &&
          a.side === scorer.side,
      )
    )
      return null;
    const coords = frame[scorer.side];
    const sx = coords[scorer.slot * 2]!,
      sz = coords[scorer.slot * 2 + 1]!;
    if (!gatherers) {
      const near = [];
      for (let i = 1; i < coords.length / 2; i++) {
        if (i === scorer.slot) continue;
        near.push({ i, d: Math.hypot(coords[i * 2]! - sx, coords[i * 2 + 1]! - sz) });
      }
      near.sort((a, b) => a.d - b.d);
      gatherers = near.slice(0, 3).map((n, k) => ({
        side: scorer.side,
        slot: n.i,
        angle: Math.PI * (0.35 + 0.65 * k),
      }));
      // Toplananlar varınca kendi sevinçlerini yapar (golün sırasıyla değişen çeşit).
      const base = opts.actions.find((a) => a.kind === "celebrate");
      for (const [k, g] of gatherers.entries())
        opts.actions.push({
          t: cheerT + 2.1 + 0.2 * k,
          side: g.side,
          slot: g.slot,
          kind: "celebrate",
          variant: (base?.variant ?? 0) + k + 1,
          cheer: mateCheer((base?.variant ?? 0) + k, k === 0),
        });
    }
    const [wx, wz] = toWorld(sx, sz);
    const out = new Map<string, { x: number; z: number; k: number }>();
    for (const [k, g] of gatherers.entries()) {
      const r = 1.05 + 0.15 * k;
      out.set(g.side + g.slot, {
        x: wx + Math.cos(g.angle) * r,
        z: wz + Math.sin(g.angle) * r,
        k: THREE.MathUtils.smoothstep(t, cheerT + 0.4 + 0.15 * k, cheerT + 2.4 + 0.15 * k),
      });
    }
    return out;
  }
  function cameraTarget(
    mode: RenderState["mode"],
    bx: number,
    bz: number,
    sx: number,
    sz: number,
    time: number,
    party = 0,
  ) {
    if (opts.continuous && mode !== "behindGoal" && mode !== "shooter" && mode !== "player") {
      // Güney tribününde orta merdivenin sekizinci sırası, ayakta göz hizası.
      if (mode === "stand") {
        target.pos.set(0.36, 8 * ROW_RISE + 1.86, 34 + SIDE_GAP + 7.5 * ROW_DEPTH);
        target.look.set(bx, 0.9, bz);
        return;
      }
      // Teknik alanın ön kenarında sabit göz hizası. Devre değişince kulübe yer değiştirmez.
      if (mode === "homeBench" || mode === "awayBench") {
        target.pos.set(mode === "homeBench" ? -BENCH_X : BENCH_X, 1.74, -36.15);
        target.look.set(bx, 0.85, Math.max(-34, bz));
        return;
      }
      // Saha kenarında da top ile kamera arasındaki uzaklık değişmez.
      const wide = mode === "wide";
      const close = mode === "close";
      const attack = THREE.MathUtils.smoothstep(Math.abs(bx), 25, 51);
      const x = bx * (wide ? 0.65 : close ? 1 : 1 + attack * 0.027);
      const z = bz * (wide ? 0.42 : 1);
      target.pos.set(
        wide ? x : close ? bx * 0.93 - 1.8 : x - Math.sign(bx) * attack * 9 - 2.4 * (1 - attack),
        wide ? 56 : close ? 1.79 : 10.95 - attack * 0.45,
        z + (wide ? 36 : close ? 5.9 : 22.1 + attack * 1.4),
      );
      target.look.set(x, close ? 0.95 : 0.5, z);
    } else if (mode === "behindGoal") {
      // Kalenin arkasından, yüksekten: bakış kaleyle top arasında ortalanır, top köşedeyken de
      // kale kadrajda kalır (iki yöne bakışın ortası; aralarındaki açı görüş açısından küçük).
      const cx = goalWorldX + dir * BEHIND_GOAL_DISTANCE;
      const cz = bz * 0.15;
      target.pos.set(cx, BEHIND_GOAL_HEIGHT, cz);
      const toGoal = goalDirection.set(goalWorldX - cx, -cz).normalize();
      const toBall = ballDirection.set(bx - cx, bz - cz).normalize();
      // Sevinçte kale kadrajdan çıkabilir, kamera golcüye döner.
      const mid = toGoal
        .multiplyScalar(1 - 0.85 * party)
        .add(toBall)
        .normalize();
      target.look.set(cx + mid.x * 24, 0.9, cz + mid.y * 24);
    } else if (mode === "shooter") {
      // Golü atanın arkası: oyuncudan kaleye doğru bakan omuz üstü açı.
      const to = shotDirection.set(goalWorldX - sx, 0, -sz).normalize();
      target.pos.set(sx - to.x * 9, 4, sz - to.z * 9);
      target.look.set(goalWorldX, 1.2, 0);
    } else if (mode === "player") {
      // Oyuncu (Burak, 2026-12-21): golü atanı önden-yandan, göğüs hizasından yakın plan.
      // Kale yönüne göre sabit taraf: vuruşta da sevinçte de yüzü kadrajda kalır.
      const to = shotDirection.set(goalWorldX - sx, 0, -sz).normalize();
      // Hücumcu sıçrarken kamerayı markajın açık tarafında tut.
      // Temas anında baş ve top, normal kadrajın üstünde kalabiliyor.
      let side = sz > 0 ? -1 : 1;
      let lift = 0;
      for (const action of opts.actions) {
        const air = action.air;
        if (
          !air?.striker ||
          air.kind !== "header" ||
          action.side !== opts.scorer?.side ||
          action.slot !== opts.scorer.slot ||
          Math.abs(time - air.release) > 1.45
        )
          continue;
        const age = time - air.release;
        lift =
          THREE.MathUtils.smoothstep(age, -1.45, -0.42) *
          (1 - THREE.MathUtils.smoothstep(age, 0.31, 1.35));
        if (air.marker) {
          const dz = air.marker.z - air.striker.z,
            dx = air.marker.x - air.striker.x;
          const cross = dz * (goalWorldX - air.striker.x) + dx * air.striker.z;
          side = THREE.MathUtils.lerp(side, cross > 0 ? -1 : 1, lift);
        }
        break;
      }
      target.pos.set(
        sx + to.x * (2.7 + lift * 0.6) - to.z * (1.5 + lift * 1.25) * side,
        1.45 + lift * 0.54,
        sz + to.z * (2.7 + lift * 0.6) + to.x * (1.5 + lift * 1.25) * side,
      );
      target.look.set(sx, 1.05 + lift * 0.31, sz);
    } else if (mode === "close") {
      // Yakın (kavga): topun olduğu yere yandan, göz hizasının biraz üstünden.
      target.pos.set(bx + 4, 3.2, bz + 8.5);
      target.look.set(bx, 1, bz);
    } else {
      target.pos.set(bx * 0.95, 12, bz * 0.4 + 28);
      target.look.set(bx, 0.5, bz);
    }
  }

  /** Oyuncuların son çizildiği yer (stride.ts). */
  const strides: Record<Side, { x: number; z: number }[]> = { home: [], away: [] };
  const pitchObjects = [
    ...new Set([...bodies, ...touchlineObjects]),
    ballFx.group,
    ball.mesh,
    ring,
    shadows.mesh,
    ...(projected ? [projected.mesh] : []),
  ];
  const hiddenForInterview: THREE.Object3D[] = [];
  let interviewSet: ReturnType<typeof pitchInterview> | undefined;
  let lastT: number | null = null;
  const sampleContact = contactClock();
  return {
    portrait(side, slot) {
      const rig = teams[side][slot];
      if (!renderer || !rig || !assets.player) return;
      try {
        rig.setDistant?.(false);
        return renderPortrait(renderer, rig.group);
      } catch {
        // Portre desteklenmiyorsa kart yine de açılabilsin.
        return undefined;
      }
    },
    pick(x, y) {
      const point = new THREE.Vector3();
      let best = 24;
      let picked = null;
      for (const side of ["home", "away"] as const)
        teams[side].forEach(({ group }, slot) => {
          if (!group.visible) return;
          point.copy(group.position);
          point.y += 0.9;
          point.project(camera);
          if (Math.abs(point.z) > 1) return;
          const distance = Math.hypot(
            ((point.x + 1) * canvas.clientWidth) / 2 - x,
            ((1 - point.y) * canvas.clientHeight) / 2 - y,
          );
          if (distance < best) {
            best = distance;
            picked = { side, slot };
          }
        });
      return picked;
    },
    render({
      interview,
      frame: record,
      t,
      ballHeight,
      mode,
      live,
      contacts = [],
      movement,
      swapped,
      snap = false,
      cameraCut = false,
      boots = false,
      replay,
      walkout,
      ceremony,
    }) {
      if (monitor) monitor.group.visible = false;
      if (interviewSet) for (const o of interviewSet.objects) o.visible = false;
      if (interview && t >= interview.start && assets.player && mode === "broadcast" && !replay) {
        const reset = snap || lastT === null || t < lastT || lastT < interview.start;
        const step = reset ? 0 : t - lastT!;
        lastT = t;
        if (!interviewSet) {
          const kit = interview.position === "GK" ? keepers[interview.side] : opts[interview.side];
          interviewSet = pitchInterview(scene, assets.player, kit, interview);
          for (const obj of interviewSet.objects.slice(0, 2))
            if (obj instanceof THREE.Group) kitDaylight(obj);
        }
        for (const o of interviewSet.objects) o.visible = true;
        for (const obj of pitchObjects)
          if (obj.visible) {
            hiddenForInterview.push(obj);
            obj.visible = false;
          }
        try {
          interviewSet.update(camera, t - interview.start, step, reset);
          sky?.position.copy(camera.position);
          followLight(0, 23, "close");
          look.render();
        } finally {
          for (const o of hiddenForInterview) o.visible = true;
          hiddenForInterview.length = 0;
        }
        return;
      }
      if (walkout !== undefined) {
        // İki sıra halinde yedek kulübelerinin arasından sahaya gir.
        const dt = lastT === null || snap ? 0 : Math.max(0, walkout - lastT);
        lastT = walkout;
        ball.mesh.visible = ring.visible = false;
        const exitTime = walkout + EXIT_SECONDS - 6;
        const leader = entranceStep("home", 0, exitTime);
        const forward = leader.z - 34.4;
        const lift = THREE.MathUtils.smoothstep(walkout, 2, 6);
        camera.position.set(4.6 + lift * 4, 2.15 + lift * 2.1, forward + 10);
        camera.near = 0.1;
        camera.fov = Math.min(82, (36 + lift * 6) * Math.max(1, 1.46 / camera.aspect));
        camera.updateProjectionMatrix();
        camera.lookAt(0, 1.15, forward - 2.3);
        if (ceremony) {
          const pan = Math.sin((walkout - LINEUP_AT - 2.5) * 0.56) * 5;
          camera.position.set(pan, 2.5, Math.max(16, 28 / camera.aspect));
          camera.fov = 54;
          camera.updateProjectionMatrix();
          camera.lookAt(pan * 0.55, 1, -4.5);
        }
        gazePoint.set(0, 1, 0);
        let n = 0;
        for (const side of ["home", "away"] as const)
          teams[side].forEach((rig, i) => {
            const p = live?.lineups?.[side][i];
            if (p) {
              rig.setIdentity?.(p.playerId, p.position);
              rig.setNumber?.(p.shirtNumber ?? undefined);
            }
            const pose = entranceStep(side, entranceRank(i), exitTime);
            const { x, z } = ceremony
              ? openingPose(side, i, walkout)
              : { x: pose.x, z: pose.z - 34.4 };
            gazePoint.set(
              x + Math.sin(pose.yaw + pose.glance) * 4,
              1.5,
              z + Math.cos(pose.yaw + pose.glance) * 4,
            );
            if (ceremony) gazePoint.set(x, 1.6, z + 6);
            rig.group.visible = z >= -38.4;
            rig.setDistant?.(false);
            rig.update(x, z, walkout, dt, gazePoint, snap, undefined, undefined, false);
            if (rig.group.visible) shadows.put(n++, x, z, 1, 0.76, rig.group.rotation.y);
          });
        shadows.mesh.count = n;
        shadows.mesh.instanceMatrix.needsUpdate = true;
        projected?.update();
        turf.update(camera, canvas.height, gazePoint, walkout);
        look.render();
        return;
      }
      const sample = sampleContact(opts.actions, t, snap);
      if (sample) {
        t = sample.t;
        ballHeight = sample.height;
      }
      const carrying = playingCarrier(movement, t, live?.carrier);
      const { frame, cues } = groundPlay(
        passSteps(opts.actions, record, t, !!swapped),
        contacts,
        t,
        ballHeight,
        swapped,
        movement,
        carrying,
      );
      const guards = guarding(
        opts.actions,
        movement,
        frame,
        cues,
        contacts,
        t,
        ballHeight,
        carrying,
        !!swapped,
      );
      const dt = lastT === null || snap ? 0 : t - lastT;
      // Geri sarıldıysa (baştan oynatma) oyuncular da atlar.
      const jump = snap || lastT === null || dt < 0;
      lastT = t;
      flags.time.value = t;
      // Dar açı yakınlaştırır: uzaktaki tribün de yakındaymış gibi ayrıntılı çizilir.
      stands.setView(
        camera.position,
        ((opts.lowPower ? 10 : 48) * BASE_FOV) / Math.min(BASE_FOV, camera.fov),
      );
      const track = movement ? trackOf(movement.frames, movement.interval) : null;
      // Son düdükte kazananın tribünü gol gibi coşar, takım önüne gelince yeniden.
      const finale = live && track?.finale && t >= track.finale.t ? track.finale : null;
      const cheerT = finale?.winner
        ? finale.fans && t > finale.fans.from
          ? finale.fans.from + 9 * Math.floor((t - finale.fans.from) / 9)
          : finale.t
        : (live?.cheerT ?? opts.cheerT ?? null);
      const cheerSide = finale?.winner ?? live?.cheerSide ?? opts.scorer?.side ?? null;
      const [ballX, ballZ] = toWorld(...record.ball);
      const mood = crowdMood(t, live ? LIVE_PACE : 1, cheerT, cheerSide, [ballX, ballZ], !finale);
      stands.update(mood);
      above?.update(mood);
      show.update(t, cheerT, cheerSide);
      if (track?.shots !== planned) shots = withMascots((planned = track?.shots) ?? [], hasMascot);
      // Korner olayı eldivenle aynı anda gelebilir. Çelinen topu
      // aniden çime indirmek yerine kısa bir yayla çizgi dışına taşı.
      let cleared: ReturnType<typeof tipToCorner>;
      let tipped: Knock | undefined;
      for (const a of opts.actions) {
        if (a.spill !== undefined && a.flight && a.reach && t > a.flight.end && t < a.spill)
          ballHeight = spillHeight(a.reach.height, t - a.flight.end, a.spill - a.flight.end);
        if (!a.parry || !a.flight?.deflection || !a.reach) continue;
        const age = t - a.flight.end;
        if (
          movement &&
          movement.interval > 0 &&
          age >= 0 &&
          age < 8 &&
          (a.fingertip || a.keeperPlan?.style === "palm") &&
          a.reboundShot === undefined
        ) {
          const f = a.flight;
          const x = f.x + f.dx + f.extra,
            z = f.z + f.dz + f.deflection;
          for (
            let i = Math.ceil((f.end + 2.6) / movement.interval);
            i < movement.frames.length;
            i++
          ) {
            const frame = movement.frames[i]!;
            const span = frame.t - f.end;
            if (span >= 8) break;
            const [cx, cz] = toWorld(...frame.ball);
            if (Math.sign(z) * cz < 0 || Math.sign(x) * cx < 41) break;
            if (Math.sign(z) * cz < 32 || Math.sign(x) * cx < 51) continue;
            const post = ontoPost(a.shotSeq ?? 0, x, z, a.reach.height);
            if (post && age < post.after) {
              const u = age / post.after;
              cleared = {
                x: x + (post.x - x) * u,
                z: z + (post.z - z) * u,
                height: a.reach.height + (post.height - a.reach.height) * u,
                blend: 1,
              };
            } else if (post) {
              const since = age - post.after;
              cleared = tipToCorner(
                post.x,
                post.z,
                post.height,
                since,
                span - post.after,
                cx,
                cz,
                1.3,
              );
              // Direkten önce sahaya geri seker, sonra çizgiyi geçer.
              if (cleared) cleared.x -= Math.sign(x) * backOff(since);
              tipped = {
                t: t - since,
                side: Math.sign(x) * (swapped ? -1 : 1),
                bar: false,
                z: Math.abs(post.z),
                fall: [],
              };
            } else
              cleared = tipToCorner(
                x,
                z,
                a.reach.height,
                age,
                span,
                cx,
                cz,
                a.keeperPlan?.style === "palm" ? 1.18 : 3.95,
              );
            break;
          }
        }
        if (age >= 0 && age < 0.8) {
          const reboundHeight =
            a.reach.height +
            (a.keeperPlan?.style === "palm" ? 1.18 : 1.74) * age -
            4.905 * age * age;
          ballHeight = Math.max(ballHeight, reboundHeight);
        }
      }
      // Yakın temas ve serbest uçuşta önceki taşıyıcı ile savunmacının
      // ayak düzeltmeleri topu aynı anda iki farklı yere çekmesin.
      let spin: DrivenShot | Loft | undefined = (frame as PlayFrame).loft?.flight;
      let footInfluence = 1;
      let movingPass: ClipAction | undefined;
      for (const action of opts.actions) {
        const lane = action.passLane ?? action.crossing;
        if (lane && t >= lane.start && t <= lane.end) {
          movingPass = action;
          if (action.passLane) {
            footInfluence = 0;
            ballHeight = Math.max(
              ballHeight,
              passHop(action.passLane.hop, t - lane.start - IMPACT),
            );
          }
        }
        if (action.drive?.kind && t >= action.drive.release && t <= action.drive.end)
          spin = action.drive;
        if (action.drive?.cross && t >= action.drive.cross.start && t <= action.drive.end)
          footInfluence = 0;
        const plan = action.preparation;
        // Pasta top sürüşten vuruş yerine yumuşak geçer, son anda yön değiştirmez.
        const early = action.pass ? 0.3 : 0.1;
        if (!plan || t < plan.start - early || t > plan.release + 0.25) continue;
        const inFlight = action.drive && t >= action.drive.end;
        if (inFlight) continue;
        footInfluence = Math.min(
          footInfluence,
          1 -
            THREE.MathUtils.smoothstep(t, plan.start - early, plan.start) +
            THREE.MathUtils.smoothstep(t, plan.release + 0.085, plan.release + 0.25),
        );
        if (t >= plan.start && t <= plan.release && !(plan.firstTime && action.target))
          ballHeight = 0;
      }
      let [bx, bz] = shotPosition(opts.actions, t, ...toWorld(...frame.ball), swapped);
      if (cleared) {
        const sign = swapped ? -1 : 1;
        bx += cleared.blend * (sign * cleared.x - bx);
        bz += cleared.blend * (sign * cleared.z - bz);
        ballHeight += cleared.blend * (cleared.height - ballHeight);
      }
      // Yakında bütün kameralarda çap 22 cm. Uzakta görünürlük için
      // yapılan büyütme kramponla temas ölçüsünü değiştirmesin.
      if (opts.continuous) {
        // Uzaktan seçilsin diye büyür; kamera topa yaklaştıkça (şut, faul, sevinç) gerçek boyuna iner.
        const apart =
          camera.position.distanceTo(ball.mesh.position) * Math.tan((camera.fov * Math.PI) / 360);
        const extra =
          mode === "close"
            ? 0
            : (mode === "wide" ? 0.5 : 0.4) * THREE.MathUtils.smoothstep(apart, 7, 17);
        ball.mesh.scale.setScalar(1 + extra * footInfluence);
      }
      // Köşe yayındaki, elde tutulan ve kavisli uçan top (corner-scene.ts, throw-in.ts).
      const met = opts.actions.find((a) => a.air && t < a.air.release + 0.05)?.air?.release;
      const held = track ? setBall(track, frame, t, !!swapped, met) : undefined;
      if (held) {
        bx += (held.x - bx) * held.weight;
        bz += (held.z - bz) * held.weight;
        ballHeight += (held.height - ballHeight) * held.lift;
        footInfluence *= 1 - Math.max(held.weight, held.lift);
      }
      const acts = track ? setActs(track, frame, t, !!swapped) : undefined;
      const hit = netImpact(opts.actions, t, swapped);
      const knock = tipped ?? frameKnock(movement, t, record.t - t, swapped);
      const roof = knock && overRoof(knock, t, ballHeight);
      if (roof) ballHeight = roof.height;
      if (hit) [bx, ballHeight, bz] = ballInNet(hit, bx, ballHeight, bz);
      // Yatanın üstüne top düşmez, faulü yapan basmaz (apart.ts).
      const lying = live && track ? lyingFoul(track.fouls, t) : undefined;
      let bed: { x: number; z: number } | undefined;
      if (lying) {
        const { side, slot } = lying.foul.victim;
        // Düşüş gövdeyi ayak yerinden ileri taşır: boşluk kalçanın çevresindedir.
        const { x, z } =
          teams[side][slot]!.pelvis?.getWorldPosition(shadowPoint) ??
          teams[side][slot]!.group.position;
        bed = { x, z };
        if (ballHeight < 0.6 && !held) [bx, bz] = apart(bx, bz, bed, ROOM.ball, lying.weight);
      }
      const fixedBall = (record as PlayFrame).locked;
      if (fixedBall) {
        bx = record.ball[0] / 10 - 52.5;
        bz = record.ball[1] / 10 - 34;
        ballHeight = 0;
        footInfluence = 0;
      }
      const radius = BALL_R * ball.mesh.scale.x;
      // Oyun durmuşken top kendiliğinden yerine kaymaz: yeni top duran topun yerine konur.
      // Tribüne giden top gözden kaybolur, aut için yenisi konur.
      const lost = opts.actions.some(
        ({ drive: d }) => d?.over !== undefined && t > d.end && runOff(d, t - d.end)?.gone,
      );
      ball.mesh.visible = !lost && (!(record as PlayFrame).hidden || (held?.weight ?? 0) > 0.99);
      ball.mesh.position.set(bx, radius + ballHeight, bz);
      const gestures = signals(movement, t, carrying);
      const step = upcomingStep(movement, record.t);
      const gather = celebrationGather(frame, t);
      let entered = false;
      let nearest = Infinity;
      let shadowCount = 0;
      let weight = 0;
      let boot = false;
      for (const side of ["home", "away"] as const) {
        const coords = frame[side];
        teams[side].forEach((rig, i) => {
          if (live) {
            const player =
              (track && shownPlayer(track.swaps, t, side, i)) ?? live.lineups?.[side][i];
            rig.group.visible = !player || !live.sentOff.has(player.playerId);
            if (!rig.group.visible) return;
            if (player) rig.setIdentity?.(player.playerId, player.position);
            // Yerine geçen oyuncu kenardan başlar: eski yerinden kayarak gelmesin.
            entered = !!player && shown.get(rig) !== player.playerId;
            if (player) shown.set(rig, player.playerId);
            rig.setNumber?.(player?.shirtNumber ?? undefined);
          } else rig.group.visible = true; // önceki karede kadraj dışındaysa
          let [x, z] = toWorld(coords[i * 2]!, coords[i * 2 + 1]!);
          const join = gather?.get(side + i);
          if (join) {
            x += (join.x - x) * join.k;
            z += (join.z - z) * join.k;
          }
          if (live && (mode === "close" || mode === "broadcast"))
            nearest = Math.min(nearest, (x - bx) ** 2 + (z - bz) ** 2);

          const guard = guards[side][i];
          x += guard?.dx ?? 0;
          z += guard?.dz ?? 0;
          if (bed && lying && side === lying.foul.fouler.side && i === lying.foul.fouler.slot)
            [x, z] = apart(x, z, bed, ROOM.fouler, lying.weight);
          // Kaleci uçarken sınırlanmaz.
          if (live && i > 0) {
            const at = strides[side][i];
            if (at && !jump && !entered) [x, z] = stride(at, x, z, dt, { x: bx, z: bz });
            strides[side][i] = { x, z };
          }
          const motion = step?.(side, i);
          // Maç sonunda oyuncular topa değil birbirlerine ve tribüne bakar.
          const mood = finale ? moodAt(finale, t, side, i) : undefined;
          if (mood) {
            const [lx, lz] = toWorld(mood.x, mood.y);
            gazePoint.set(swapped ? -lx : lx, 0.1, swapped ? -lz : lz);
          }
          rig.update(
            x,
            z,
            t,
            jump ? 0 : dt,
            mood ? gazePoint : ball.mesh.position,
            jump || entered,
            cues[side][i],
            live?.condition?.[side][i],
            !!carrying && carrying.side !== side,
            motion?.cut,
            motion?.brake,
            carrying?.side === side,
            motion?.start,
            mood
              ? {
                  kind: mood.kind,
                  weight: mood.weight,
                  hand: 1,
                  beat: (t / 1.5) % 1,
                  ...(mood.kind === "raise"
                    ? {
                        cheer: {
                          kind: fansCheer(i + 1),
                          time: ((t + i) / 2.6) % CHEER_SECONDS,
                          seed: (i * 0.37) % 1,
                        },
                      }
                    : {}),
                }
              : gestures?.get((side === "home" ? 0 : 11) + i),
            acts?.get((side === "home" ? 0 : 11) + i),
            guard,
          );
          const c = rig.contact;
          if (!fixedBall && c && c.weight > 0) {
            // Görsel düzeltme yalnızca yakın temasta. Diğer oyuncuların baktığı top ve kayıt değişmez.
            // Temastan sonra sadece krampon ile çıkış noktası arasındaki
            // farkı söndür. Serbest uçuş mesafesini tekrar ayağa çekme.
            if (c.launch) {
              const sign = swapped ? -1 : 1;
              c.point.x += ball.mesh.position.x - sign * c.launch.x;
              c.point.z += ball.mesh.position.z - sign * c.launch.z;
              c.point.y = ball.mesh.position.y;
            }
            const distance = c.point.distanceTo(ball.mesh.position);
            // Kayıt, tutulan topu sıfır yüksekliğe indirir. Tutma süresinde
            // düşey fark eldiven bağını erken koparmasın. Pas uzaklaşınca bırak.
            const fade = c.held
              ? THREE.MathUtils.smoothstep(
                  Math.hypot(c.point.x - ball.mesh.position.x, c.point.z - ball.mesh.position.z),
                  c.grip ? 3.6 : 1.15,
                  c.grip ? 5 : 2.65,
                )
              : c.carrying
                ? THREE.MathUtils.smoothstep(distance, 1.1, 1.65)
                : THREE.MathUtils.smoothstep(distance, 0.75, 1.25);
            const w = c.weight * (1 - fade) * (i === 0 ? 1 : footInfluence);
            if (w > weight) {
              weight = w;
              boot = i !== 0 && !c.launch && !c.held;
              contactPoint.copy(c.point);
            }
          }
        });
      }
      // Kayan oyuncu ve uçan kaleci çimde iz bırakır.
      const drag = (side: Side, slot: number, start: number, width: number, low: number) => {
        const rig = teams[side][slot];
        const hip = rig?.group.visible ? rig.pelvis?.getWorldPosition(shadowPoint) : undefined;
        if (!rig || !hip || hip.y > low) return;
        const key = `${side}${slot}@${start.toFixed(1)}`;
        marked.drag(key, t, hip.x, hip.z, rig.group.rotation.y, width, !!swapped);
      };
      for (const a of opts.actions) {
        const age = t - a.t - ACTION_LEAD[a.kind];
        if (age < -0.4 || age > 0.6) continue;
        if (a.kind === "tackle") drag(a.side, a.slot, a.t, 0.5, 0.6);
        else if (a.kind === "dive" && a.slot === 0 && age > 0 && (a.reach?.lateral ?? 0) > 0.9)
          drag(a.side, 0, a.t, 0.62, 0.45);
      }
      for (const side of ["home", "away"] as const)
        for (const [slot, cue] of cues[side].entries())
          if (cue?.kind === "slide" && cue.elapsed < 0.5)
            drag(side, slot, t - cue.elapsed, 0.5, 0.66);
      marked.update(t, !!swapped);
      // İki iskelet güncellendikten sonra aynı faulün rakibini bul.
      // Temiz top kapma ve kart kararları bu hareketi başlatmaz.
      for (const a of opts.actions) {
        if (a.kind !== "tackle" || a.variant === undefined || !a.slot) continue;
        const age = t - a.t - ACTION_LEAD.tackle;
        if (age < -0.28 || age > 0.23) continue;
        const rival = opts.actions.find(
          (b) => b.kind === "trip" && b.variant === a.variant && b.side !== a.side,
        );
        if (!rival?.slot) continue;
        const defender = teams[a.side][a.slot],
          victim = teams[rival.side][rival.slot];
        if (victim?.group.visible && defender?.group.visible && victim.shirt)
          defender.holdShirt?.(victim.shirt, age);
      }
      if (weight > 0) {
        if (boot) {
          bootDelta.subVectors(contactPoint, ball.mesh.position).multiplyScalar(weight);
          if (dt > 0 && dt < 0.2 && !snap) {
            const step = lastBootDelta.distanceTo(bootDelta);
            if (step > dt * 6) bootDelta.lerp(lastBootDelta, 1 - (dt * 6) / step);
          }
          ball.mesh.position.add(bootDelta);
          lastBootDelta.copy(bootDelta);
        } else ball.mesh.position.lerp(contactPoint, weight);
        ball.mesh.position.y = Math.max(ball.mesh.position.y, BALL_R * ball.mesh.scale.x);
      }
      // Ayağın topu bırakması aynı süreklilik sınırına tabi. Pas, şut,
      // eldiven, kamera atlaması ve saha dışında eski ofseti taşımıyoruz.
      if (!boot) {
        const d = lastBootDelta.length();
        if (
          weight === 0 &&
          d > 0 &&
          !snap &&
          dt > 0 &&
          dt < 0.2 &&
          !spin &&
          !movingPass &&
          !held &&
          !lost &&
          !cleared &&
          footInfluence === 1 &&
          ballHeight < 0.18 &&
          Math.abs(bx) + d < 52.5 &&
          Math.abs(bz) + d < 34 &&
          !opts.actions.some((a) => a.drive && t >= a.drive.release && t <= a.drive.end)
        ) {
          lastBootDelta.multiplyScalar(Math.max(0, 1 - (6 * dt) / d));
          ball.mesh.position.add(lastBootDelta);
          ball.mesh.position.y = Math.max(ball.mesh.position.y, BALL_R * ball.mesh.scale.x);
        } else lastBootDelta.set(0, 0, 0);
      }
      if (opts.preciseFeet && ball.mesh.visible && !fixedBall && !held && !movingPass) {
        // Önce bacakları son top hedefine yerleştir, sonra en derin teması
        // çöz. Topun uçuşuna ve kalecinin elindeki topa dokunma.
        clearTouch.reset();
        for (const side of ["home", "away"] as const) {
          for (const rig of teams[side]) {
            if (!rig.group.visible || !footInfluence) continue;
            rig.finishTouch?.(ball.mesh.position, footInfluence);
            if (spin || ballHeight > 0.15 || footInfluence < 0.99 || !rig.boots) continue;
            if (rig.group.position.distanceToSquared(ball.mesh.position) > 2.56) continue;
            for (const shoe of rig.boots) clearTouch.check(shoe, ball.mesh.position);
          }
        }
        clearTouch.apply(ball.mesh.position);
      }
      // Son temas topun yerini değiştirebilir. Açıklığı ve ayak
      // gölgelerini bu son konumdan, takım sırasından bağımsız hesapla.
      for (const side of ["home", "away"] as const) {
        teams[side].forEach((rig, i) => {
          if (!rig.group.visible) return;
          const { x, z } = rig.group.position;
          // Önceden atılan yan adımdan sonra koşu salınımındaki bir
          // krampon hâlâ pas yoluna uzanabilir. Yakın gerçek kemiklerde
          // son açıklığı koru. Alıcı ve vuranın teması serbest kalır.
          if (
            movingPass &&
            ball.mesh.position.y < 0.28 &&
            !(movingPass.side === side && (i === movingPass.slot || i === movingPass.passTarget)) &&
            (x - ball.mesh.position.x) ** 2 + (z - ball.mesh.position.z) ** 2 < 1.6 &&
            rig.shadowJoints
          ) {
            clearBoots(rig, ball.mesh.position, shadowPoint, radius);
          }
          const foot = rig.bodyOffset;
          const dx = foot?.x ?? 0,
            dz = foot?.z ?? 0;
          const cos = Math.cos(rig.group.rotation.y),
            sin = Math.sin(rig.group.rotation.y);
          // Dalışta modelin dönüş merkezi ayakların yanında kalır. Gölge
          // kalçanın altına gelir ve yana yatarken gövde boyunca uzar.
          const hip = i === 0 ? rig.pelvis?.getWorldPosition(shadowPoint) : undefined;
          const flat = hip ? 1 - THREE.MathUtils.smoothstep(hip.y, 0.32, 0.8) : 0;
          const px = hip?.x ?? rig.group.position.x + dx * cos + dz * sin,
            pz = hip?.z ?? rig.group.position.z - dx * sin + dz * cos;
          shadows.put(
            shadowCount++,
            px,
            pz,
            (1.0 + flat * 0.79) * (1 - 0.6 * THREE.MathUtils.smoothstep(foot?.y ?? 0, 0.13, 0.65)),
            0.76,
            rig.group.rotation.y,
            0.62,
          );

          // Kramponun altındaki küçük gölge ayağın kalkmasıyla daralır.
          if (rig.shadowJoints && (x - bx) ** 2 + (z - bz) ** 2 < (opts.lowPower ? 100 : 1600)) {
            for (const joint of rig.shadowJoints) {
              joint.getWorldPosition(shadowPoint);
              const w = 1 - THREE.MathUtils.smoothstep(shadowPoint.y, 0.05, 0.23);
              if (w <= 0) continue;
              turf.press(shadowPoint.x, shadowPoint.z, w);
              shadows.put(
                shadowCount++,
                shadowPoint.x,
                shadowPoint.z,
                0.32 * w,
                0.5 * w,
                rig.group.rotation.y,
              );
            }
          }
        });
      }
      if (edge && track && movement) {
        // Çizgi kenarındakiler önceki karenin kadrajına göre elenir; onlara kesilen planın ilk
        // karesinde kamera henüz yerinde değildir, hepsi çizilir.
        const next = mode === "broadcast" && !replay ? shotAt(shots, t) : undefined;
        const near = !!next && EDGE_SHOTS.has(next.kind);
        const cut = jump || (near && next.from !== onAir?.from);
        frustum.setFromProjectionMatrix(
          projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
        edge.update(
          movement.frames,
          movement.interval,
          track,
          movement.events ?? [],
          swapped ? mirrorFrame(record) : record,
          t,
          jump ? 0 : dt,
          jump,
          !!swapped,
          (x, z) => cut || frustum.intersectsSphere(bounds.set(shadowPoint.set(x, 1.4, z), 2.4)),
          near,
        );
        bounds.radius = 3.5;
        for (const { visible, position, rotation } of edge.groups)
          if (visible) shadows.put(shadowCount++, position.x, position.z, 1, 0.76, rotation.y);
      }
      const airing = live && mode === "broadcast" && !replay ? shotAt(shots, t) : undefined;
      for (const side of ["home", "away"] as const) {
        const rig = mascots[side];
        if (!rig) continue;
        const { group } = rig;
        const onAir = airing?.kind === "mascot" && airing.side === side ? airing.from : undefined;
        const zoom = Math.tan((camera.fov * Math.PI) / 360) / Math.tan(Math.PI / 9);
        const near = onAir !== undefined || camera.position.distanceTo(group.position) * zoom < 13;
        rig.update(t, { cheerT, cheerSide, onAir }, live ? LIVE_PACE : 1, near);
        if (group.visible)
          shadows.put(
            shadowCount++,
            group.position.x,
            group.position.z,
            1.5,
            1.1,
            group.rotation.y,
          );
      }
      const review =
        referee && live && !replay && !finale && movement?.events
          ? reviewAt(movement.events, t)
          : undefined;
      const showing = review?.show && mode === "broadcast";
      if (referee) {
        const pose =
          movement && track
            ? refereeAt(
                movement.frames,
                movement.interval,
                track.fouls,
                (swapped ? mirrorFrame(record) : record).ball,
                t,
                track.walls,
              )
            : null;
        if (pose && finale) {
          // Maç bitti: orta yuvarlağa yürür, iki takımın arasından çekilir.
          const u = THREE.MathUtils.smoothstep(t, finale.t + 2, finale.t + 16);
          pose.x += (525 - pose.x) * u;
          pose.y += (250 - pose.y) * u;
        }
        if (pose && review) visitMonitor(pose, review, !!swapped);
        referee.update(pose, t, jump ? 0 : dt, jump, !!swapped);
        const { group } = referee.rig;
        if (group.visible)
          shadows.put(shadowCount++, group.position.x, group.position.z, 1, 0.76, group.rotation.y);
      }
      // Dönüş ekseni ve hızı, ayağın/eldivenin değiştirdiği son yolu izlesin.
      ballHeight = Math.max(0, ball.mesh.position.y - radius);
      // Çime ve ayağa çarpma anları kayıttan: ezilme, kalkan çim ve su aynı ana denk gelir.
      const impacts = track
        ? recentImpacts(track.legs, record.t).map((h) =>
            swapped ? { ...h, x: -h.x, z: -h.z, dx: -h.dx, dz: -h.dz } : h,
          )
        : [];
      ballPress.set(0, 0, 0);
      const last = impacts[0];
      if (last) {
        const squash = squashAt(record.t - last.t, last.force, last.kick);
        if (last.kick) ballPress.set(last.dx, 0, last.dz).multiplyScalar(squash);
        else ballPress.set(0, squash, 0);
      }
      ball.move(
        ball.mesh.position.x,
        ball.mesh.position.z,
        ballHeight,
        jump,
        spin,
        ballPress.lengthSq() ? ballPress : undefined,
      );
      if (dt > 0) ballSpeed.subVectors(ball.mesh.position, ballBefore).divideScalar(dt);
      if (jump || ballSpeed.length() > 60) ballSpeed.set(0, 0, 0);
      ballBefore.copy(ball.mesh.position);
      ballFx.update(
        ball.mesh,
        ballHeight,
        radius,
        ballSpeed,
        record.t,
        impacts,
        canvas.height / (2 * Math.tan((camera.fov * Math.PI) / 360)),
      );
      shadows.mesh.count = shadowCount;
      shadows.mesh.instanceMatrix.needsUpdate = true;
      let sx = bx;
      let sz = bz;
      const focus = live && mode !== "shooter" && mode !== "player" ? live.carrier : opts.scorer;
      ring.visible = false;
      if (focus) {
        const s = teams[focus.side][focus.slot];
        if (s?.group.visible) {
          ring.visible = true;
          ring.position.x = sx = s.group.position.x;
          ring.position.z = sz = s.group.position.z;
        }
      }
      // Gol tekrarının sevinç bölümünde yayın ve kale arkası kamerası golcüye döner.
      const party =
        !live && opts.cheerT != null && (mode === "broadcast" || mode === "behindGoal")
          ? THREE.MathUtils.smoothstep(t, opts.cheerT + 0.6, opts.cheerT + 2.2)
          : 0;
      cameraTarget(mode, bx + (sx - bx) * party, bz + (sz - bz) * party, sx, sz, t, party);
      // Topun hızıyla pas yönüne önceden bak, ani duran top geçişlerinde izi sıfırla.
      const vx = bx - previousBall.x,
        vz = bz - previousBall.y;
      if (jump || cameraCut || dt > 0.35 || Math.hypot(vx, vz) > Math.max(2, 45 * dt))
        lead.set(0, 0);
      else if (dt > 0) {
        const ease = 1 - Math.exp(-dt * 5);
        lead.x += (THREE.MathUtils.clamp(vx / dt, -22, 22) - lead.x) * ease;
        lead.y += (THREE.MathUtils.clamp(vz / dt, -18, 18) - lead.y) * ease;
      }
      previousBall.set(bx, bz);
      if (live && (mode === "broadcast" || mode === "close")) {
        const predict = mode === "close" ? 0.065 : 0.18;
        target.look.x += lead.x * predict;
        target.look.z += lead.y * predict;
        if (mode === "broadcast") {
          const distance = broadcastDistance(lead.length(), Math.sqrt(nearest), ballHeight);
          target.pos.z = bz + (target.pos.z - bz) * distance;
          target.pos.y *= 0.9 + distance * 0.1;
          target.look.y += Math.min(1.8, ballHeight * 0.42);
          target.pos.y += Math.min(2, lead.length() * 0.095);
        }
      }
      if (mode === "broadcast") {
        const base = broadcastZoom(size.width, size.height);
        // Atakta yaklaşır. Alçak telefon tuvalinde kamera zaten yakındır.
        const zoom = live
          ? base *
            THREE.MathUtils.lerp(1, attackZoom(bx), THREE.MathUtils.smoothstep(base, 1.1, 1.6))
          : base;
        const { pos, look: at } = target;
        pos.sub(at);
        if (live) {
          // Televizyondaki gibi uzaktan ve alçaktan: sahanın derinliği ve karşı tribün görünür.
          pos.multiplyScalar(zoom);
          pos.y *= 0.84;
          at.z -= 1.6 * zoom;
        }
        // Sevinçte tersine yaklaşır: köşedeki küme ekranda kaybolmasın.
        else pos.multiplyScalar(THREE.MathUtils.lerp(1 + (zoom - 1) * 0.45, 0.5, party));
        pos.add(at);
        // Yakın taç çizgisinde kamera tribünün içine girmesin (yerinde döner).
        if (live) pos.z -= bz * 0.22;
        // Taçtan önce alıcıyı kadraja al. Top uçarken normal takibe dön.
        const restart =
          live &&
          !replay &&
          track?.throws.find((s) => t >= s.release - (s.long ? 3.3 : 2.5) && t < s.land + 0.6);
        if (restart) {
          const w =
            THREE.MathUtils.smoothstep(t, restart.release - 2.5, restart.release - 0.55) *
            (1 - THREE.MathUtils.smoothstep(t, restart.release, restart.land + 0.6));
          const [x, z] = toWorld(restart.target.x, restart.target.y);
          const sign = swapped ? -1 : 1;
          const dx = x * sign - bx,
            dz = z * sign - bz;
          const span = Math.hypot(dx, dz);
          const look = w * Math.min(0.42, 5 / Math.max(1, span));
          at.x += dx * look;
          at.z += dz * look;
          pos.x += dx * look * 0.65;
          pos.y += w * (restart.long ? 2.8 : -1.25);
          // Uzun taçta ilk karede topu tutan oyuncu ile ceza sahasını birlikte göster.
          // Sabit atış ve iniş noktalarını kullan, uçuşta top takibine yumuşak dön.
          if (restart.long) {
            const [ox, oz] = toWorld(restart.runX, restart.runY);
            const mx = (ox + x) * sign * 0.5;
            const mz = (oz + z) * sign * 0.5;
            const reach = Math.hypot(ox - x, oz - z);
            const frame =
              THREE.MathUtils.smoothstep(t, restart.release - 3.3, restart.release - 2.5) *
              (1 - THREE.MathUtils.smoothstep(t, restart.release, restart.land + 0.12)) *
              THREE.MathUtils.smoothstep(reach, 14, 26);
            const distance =
              Math.max(1, Math.min(1.55, 1.35 / camera.aspect)) *
              THREE.MathUtils.clamp(reach / 35, 0.85, 1.4);
            const side = mx < 0 ? -1 : 1;
            const focus = mx - 1.8 * side;
            pos.x += (focus - side * 30 * distance - pos.x) * frame;
            pos.y += (18.5 * distance - pos.y) * frame;
            pos.z += (mz + 37 * distance - pos.z) * frame;
            at.x += (focus - at.x) * frame;
            at.y += (0.9 - at.y) * frame;
            at.z += (mz + 3.3 - at.z) * frame;
          }
        }
      }
      const cut = live && mode === "broadcast" && !replay ? shotAt(shots, t) : undefined;
      // İşlemci çiziminde saha dışı modeller gösterilmediğinden kamerayı boş tribüne kesme.
      const shot =
        software && cut && (EDGE_SHOTS.has(cut.kind) || cut.kind === "mascot") ? undefined : cut;
      if (shot?.from !== onAir?.from) {
        // Plana keserek girilir; oyun sürerken (korner, serbest vuruş) kamera kayarak döner.
        if (shot || (onAir && onAir.kind !== "corner" && onAir.kind !== "freeKick"))
          cameraCut = true;
        onAir = shot;
      }
      let shotFov: number | undefined;
      if (shot) {
        const sign = swapped ? -1 : 1;
        let [fx, fz] = "x" in shot ? toWorld(shot.x, shot.y) : [0, 0];
        fx *= sign;
        fz *= sign;
        if (shot.kind !== "mascot" && "slot" in shot) {
          const { position } = teams[shot.side][shot.slot]!.group;
          fx = position.x;
          fz = position.z;
        }
        if ((shot.kind === "flag" || shot.kind === "coach") && edge) {
          const { position } =
            shot.kind === "flag" ? edge.groups[shot.who]! : edge.coaches[shot.side];
          fx = position.x;
          fz = position.z;
        }
        if (shot.kind === "mascot") {
          const { position } = mascots[shot.side]!.group;
          fx = position.x;
          fz = position.z;
        }
        const view = shotView(shot, t, fx, fz, sign);
        target.pos.set(...view.pos);
        target.look.set(...view.look);
        shotFov = (view.fov * broadcastFov(camera.aspect)) / BASE_FOV;
        if (shot.kind !== "corner") followLight(fx, fz, "close");
      }
      // Yakın plan güneş gölgesi topu değil, kameranın baktığı oyuncuyu izler.
      if (shot && shot.kind !== "corner") {
        // Gölge yukarıda planın odağına çevrildi.
      } else if (mode === "player" || mode === "shooter") followLight(sx, sz, mode);
      else followLight(bx + (sx - bx) * party, bz + (sz - bz) * party, mode);
      if (live && mode === "close") {
        const rise = Math.max(0, ball.mesh.position.y - 1.65);
        // Pas boşluğa çıktığında topu tek başına izlemek yerine alıcıyı da kadraja al.
        const pull = THREE.MathUtils.smoothstep(Math.sqrt(nearest), 1.6, 9);
        target.look.y += 0.8 * rise;
        target.pos.y += rise + pull * 4.6;
        target.pos.z += 0.75 * rise + pull * 7.5;
      }
      // Yakın çekimde hızlı şut kadrajdan çıkmadan kamerayı topa yetiştir.
      const tracking =
        live &&
        mode === "close" &&
        opts.actions.some((a) => a.flight && t >= a.flight.release && t <= a.flight.end + 0.15);
      const k =
        jump || cameraCut
          ? 1
          : live
            ? 1 - Math.exp(-dt * (tracking ? 12 : mode === "close" ? 6.2 : 3.65))
            : mode === "player"
              ? // Oyuncu, 20 Hz çizimde eski sabit %8 geçişle kamerayı
                // geçebiliyordu. Sadece bu yakın açıda gecikmeyi süreyle sınırla.
                1 - Math.exp(-Math.max(0, dt) * 18)
              : 0.08;
      const moment =
        live && mode === "broadcast" && !shot && !replay && ball.mesh.visible
          ? goalMoment(movement?.events ?? [], t) *
            THREE.MathUtils.smoothstep(Math.abs(ball.mesh.position.x), 20, 32)
          : 0;
      // Kale anında kamera çizginin hizasına kaymaz: filenin içi ve kaleci önden görünür.
      if (moment > 0)
        target.pos.x = THREE.MathUtils.lerp(
          target.pos.x,
          THREE.MathUtils.clamp(target.pos.x, -31, 31),
          moment,
        );
      camPos.lerp(target.pos, k);
      const pan = live && !jump && !cameraCut && mode === "broadcast" ? 1 - Math.exp(-dt * 6.7) : k;
      // Yakın sıradaki bayraklar ve seyirciler görüşü kapatmasın. Diğer açılarda geri al.
      const nearPlane = mode === "stand" ? 6.5 : 0.1;
      if (camera.near !== nearPlane) {
        camera.near = nearPlane;
        camera.updateProjectionMatrix();
      }
      const benchView = mode === "homeBench" || mode === "awayBench";
      if (benchView || mode === "stand") {
        const trackedBall = ball.mesh.position;
        const distance = Math.hypot(trackedBall.x - camPos.x, trackedBall.z - camPos.z);
        target.look.set(trackedBall.x, Math.max(0.85, trackedBall.y), Math.max(-34, trackedBall.z));
        if (benchView) {
          // Uzak ceza alanında topu ve kaleyi birlikte çerçevele.
          const weight =
            THREE.MathUtils.smoothstep(Math.abs(trackedBall.x), 30, 44) *
            THREE.MathUtils.smoothstep(distance, 40, 59);
          target.look.x +=
            ((Math.sign(trackedBall.x) * PITCH_L) / 2 - target.look.x) * 0.25 * weight;
          target.look.z *= 1 - 0.15 * weight;
        }
        // Yakından geçen paslarda bakış gecikmesini azalt.
        camLook.lerp(
          target.look,
          jump || cameraCut ? 1 : 1 - Math.exp(-dt * (8 + 90 / Math.max(3, distance))),
        );
      } else camLook.lerp(target.look, pan);
      // Uzun topta kamera yukarı bakar: geniş telefon ekranında da top kadrajdan çıkmaz.
      if (live && mode === "broadcast" && !shot) {
        const half = THREE.MathUtils.degToRad(broadcastFov(camera.aspect) * 0.9) * 0.5;
        const angle = (p: THREE.Vector3) =>
          Math.atan2(p.y - camPos.y, Math.hypot(p.x - camPos.x, p.z - camPos.z));
        const lift = angle(ball.mesh.position) - half * 0.78 - angle(camLook);
        if (lift > 0)
          camLook.y =
            camPos.y +
            Math.tan(angle(camLook) + lift) *
              Math.hypot(camLook.x - camPos.x, camLook.z - camPos.z);
      }
      // Öbür açılar oyuncuya zaten yakın; daraltılırsa ayakları kadraj dışında kalır.
      // Gol tekrarında yayın kamerası teleobjektif gibi biraz daha yakın: oyuncular büyür (yayın
      // görünümü, 2026-12-21). Tam maçta kadraj aynı (koridor ve pas açıları ona göre ayarlı).
      const fov =
        shotFov !== undefined
          ? shotFov
          : mode === "broadcast"
            ? broadcastFov(camera.aspect) *
              (opts.continuous ? 0.9 + 0.2 * THREE.MathUtils.smoothstep(ballHeight, 3, 10) : 0.8)
            : mode === "behindGoal"
              ? THREE.MathUtils.lerp(BASE_FOV, 24, party)
              : BASE_FOV;
      if (benchView || mode === "stand") {
        const distance = camPos.distanceTo(camLook);
        const lens =
          mode === "stand"
            ? 38 - 12 * THREE.MathUtils.smoothstep(distance, 22, 84)
            : 48 -
              29 * THREE.MathUtils.smoothstep(distance, 5, 60) -
              8 * THREE.MathUtils.smoothstep(distance, 36, 62);
        const degrees = Math.min(
          88,
          lens * Math.max(1, Math.sqrt(1.65 / Math.max(0.35, camera.aspect))),
        );
        camera.fov += (degrees - camera.fov) * k;
        camera.updateProjectionMatrix();
        aim.copy(camLook);
      } else if (moment > 0) {
        const keeper = (["home", "away"] as const)
          .map((side) => teams[side][0]!.group.position)
          .find((p) => p.x * ball.mesh.position.x > 0 && Math.abs(p.x) > 40);
        const view = frameGoal(camPos, ball.mesh.position, camera.aspect, fov, keeper);
        camera.fov = THREE.MathUtils.lerp(fov, view.fov, moment);
        camera.updateProjectionMatrix();
        aim.copy(camLook).lerp(view.look, moment);
      } else {
        aim.copy(camLook);
        if (Math.abs(camera.fov - fov) > 0.01) {
          camera.fov += (fov - camera.fov) * k;
          camera.updateProjectionMatrix();
        }
      }
      if (replay) {
        const view = replayView(replay, ball.mesh.position);
        camPos.set(...view.pos);
        camLook.set(...view.look);
        aim.copy(camLook);
        camera.fov = (view.fov * broadcastFov(camera.aspect)) / BASE_FOV;
        camera.updateProjectionMatrix();
      }
      camera.position.copy(camPos);
      if (showing) {
        camera.position.set(-8.7, 2.15, -32.4);
        aim.set(-4.97, 1.18, -36.38);
        camera.fov = Math.min(72, 32 * Math.max(1, 1.45 / camera.aspect));
        camera.updateProjectionMatrix();
      }
      // Ağı patlatan golde kamera bir an sarsılır.
      const thump = hit && hit.age > 0.08 ? Math.max(hit.force - 0.55, hit.frame ? 0.25 : 0) : 0;
      if (thump > 0 && live)
        aim.y += 0.55 * thump * Math.sin((hit!.age - 0.08) * 26) * Math.exp(-4 * (hit!.age - 0.08));
      camera.lookAt(aim);
      if (boots && ball.mesh.visible) {
        const p = ball.mesh.position;
        camera.position.set(p.x + 0.52, p.y + 1.03, p.z + 2.35);
        camera.fov = 32;
        camera.updateProjectionMatrix();
        camera.lookAt(p.x, p.y + 0.24, p.z);
      }
      if (review && movement) {
        monitor ??= reviewMonitor(scene);
        monitor.group.visible = true;
        monitor.update(review, camera, movement.frames, movement.interval, !!showing);
      }
      sky?.position.copy(camera.position);
      {
        // Animasyon saati ilerler. Kamera dışında kalan iskeletleri GPU'ya göndermeyiz.
        camera.updateMatrixWorld();
        frustum.setFromProjectionMatrix(
          projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
        // Telefonda ayrıntılı baş ve krampon yalnızca yakın planlarda çizilir.
        const far = live ? (low ? 12 : 18) : quality().detailDistance;
        for (const side of ["home", "away"] as const) {
          for (const { group, setDistant } of teams[side]) {
            if (!group.visible) continue;
            bounds.center.copy(group.position);
            bounds.center.y += 1;
            group.visible = frustum.intersectsSphere(bounds);
            if (!group.visible) continue;
            // Sınırda gidip gelen oyuncunun yüzü her karede değişmesin: girişle çıkış arasında pay.
            const edge = far * (group.userData.distant ? 0.9 : 1.06);
            const distant = camera.position.distanceToSquared(bounds.center) > edge * edge;
            group.userData.distant = distant;
            setDistant?.(distant);
          }
        }
      }
      const closeUp = !!replay || (!!shot && NEAR_SHOTS.has(shot.kind));
      // Halka oyunu izlerken topu süreni gösterir; kesilen yakın planda gereksizdir.
      if (closeUp || boots) ring.visible = false;
      turf.update(camera, canvas.height, camLook, t);
      shadows.mesh.position.y = turf.pile;
      if (projected) projected.mesh.position.y = turf.pile;

      const people = [...teams.home, ...teams.away].map(({ group }): [number, number] => [
        group.position.x,
        group.position.z,
      ]);
      const rolling = { x: ball.mesh.position.x, z: ball.mesh.position.z, roof: !!roof?.roof };
      for (const goal of [leftGoal, rightGoal])
        goal.update(hit, knock, t, turf.pile, people, rolling);
      projected?.update();
      if (opts.continuous) measurePace();
      else if (replayPace.tick(performance.now(), document.hidden)) lowerQuality();
      weather.update(t, camLook);
      look.render();
    },
    resize(width, height) {
      size.width = width;
      size.height = height;
      if (renderer && opts.continuous) {
        pace.reset();
        maxStep = 0;
        while (maxStep < 4 && scale(maxStep + 1) < scale(maxStep)) maxStep++;
        pace.step = Math.min(maxStep, pace.step);
        renderer.setDrawingBufferSize(width, height, scale(pace.step));
      } else if (renderer) {
        const ratio = scaleNow();
        if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
        renderer.setSize(width, height, false);
      }
      look.setSize(width, height);
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
    },
    dispose() {
      const released = new Set<{ dispose(): void }>();
      function release(resource?: { dispose(): void } | null) {
        if (!resource || released.has(resource)) return;
        released.add(resource);
        resource.dispose();
      }
      scene.traverse((o) => {
        if (
          o instanceof THREE.Mesh ||
          (o instanceof THREE.LineSegments && o.material instanceof THREE.LineBasicMaterial)
        ) {
          if (o instanceof THREE.InstancedMesh) o.dispose();
          if (o instanceof THREE.SkinnedMesh) release(o.skeleton);
          release(o.geometry);
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            release((m as THREE.MeshStandardMaterial).map);
            release(m);
          }
        }
      });
      release(opts.home.sponsorMap);
      release(opts.away.sponsorMap);
      weather.dispose();
      for (const rig of Object.values(mascots)) rig.dispose();
      above?.dispose();
      show.dispose();
      look.dispose();
      sun.shadow.dispose();
      turf.dispose();
      envMap?.dispose();
      release(assets.stadium);
      renderer?.dispose();
      if (renderer && !canvas.isConnected && opts.continuous) renderer.forceContextLoss();
    },
  };
}
