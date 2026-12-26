# Mimari

## Katmanlar

```
┌──────────────┐     HTTP (JSON, /api/*)       ┌──────────────┐
│   apps/web   │ ───────────────────────────▶ │  apps/server │
│ React + Vite │ ◀─────────────────────────── │   Fastify    │
└──────┬───────┘                               └──────┬───────┘
       │ şemalar, tipler, istemci                     │ şemalar, tipler
       ▼                                              ▼
┌─────────────────────────────────────────────────────────────┐
│                packages/shared (Zod sözleşmesi)              │
└─────────────────────────────────────────────────────────────┘
                                                      │ simulateMatch, generatePlayer
                                                      ▼
                                              ┌──────────────┐
                                              │packages/engine│  saf TS, bağımlılık yok
                                              └──────────────┘
         PostgreSQL (Drizzle)  ◀── server ──▶  Redis (BullMQ)
```

| Paket             | Sorumluluk                                                                                                                      | Bağımlılık kuralı                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `packages/shared` | Tipler, Zod şemaları, API sözleşmesi (`contract.ts`), tip güvenli `fetch` istemcisi, saf yardımcılar (ör. çift devreli fikstür) | Yalnızca `zod`                                                       |
| `packages/engine` | Seed'li RNG, oyuncu üretici, maç simülasyonu, CLI                                                                               | Çalışma zamanı bağımlılığı yok. Shared'dan yalnızca `import type`    |
| `apps/server`     | HTTP API, kimlik doğrulama, veritabanı, zamanlanmış işler, gizli değerler                                                       | shared, engine                                                       |
| `apps/web`        | PWA arayüzü, MSW mock API                                                                                                       | shared. Engine yalnızca `src/mocks` içinde (sahte veri üretmek için) |

## API sözleşmesi

`packages/shared/src/contract.ts` her uç noktayı tek bir nesne olarak tanımlar: `method`, `path`, `params`, `query`, `body` ve `response` şemaları.

- **Sunucu** (`apps/server/src/http/route.ts`) aynı nesneyi alıp Fastify rotası kaydeder: istek parçalarını Zod ile doğrular, işleyicinin döndürdüğü değeri **yanıt şemasıyla `parse` eder**. Şemada olmayan bir alan (ör. `potential`) yanıta giremez.
- **İstemci** (`packages/shared/src/client.ts`) aynı nesneden tip güvenli bir fonksiyon üretir: `api.getClub({ params: { clubId } })`. Yanıtı da şemayla doğrular.
- **MSW** (`apps/web/src/mocks`) aynı yolları ve şemaları kullanır.

Tüm uçlar `/api` önekiyle sunulur. Geliştirmede Vite `/api` isteklerini sunucuya yönlendirir (proxy), böylece çerezler aynı kökenden gider.

## Veri akışı: taktikten maç ekranına

```
1. Kullanıcı taktiği kaydeder      PUT /api/clubs/:id/tactic  → tactics tablosu
2. Sezon başlarken (startSeason)   eksik takımlar bot; doğrulanabilir kura → çift devreli fikstür,
                                    haftalar maç günlerine (league.matchdayCron); seasons.draw_seed (açık)
                                    her maç için seed = rastgele 32 bayt (hex)
                                    fixtures.seed (gizli), fixtures.seed_hash = sha256(seed) (açık)
3. Maç günü işi (BullMQ, her dakika) kilit anı ve maç saati gelen maçları bulur (runMatchday)
4. Kilit (maça 1 saat kala)         kadro + taktik → EngineTeam (yalnızca görünen özellikler) + motor ayarları
                                    girdi dondurulur: match_inputs (gizli)
                                    fixtures.input_hash = sha256(seed + girdi) (açık), fixtures.status = 'locked'
5. Maç saatinde                     simulateMatch(girdi.home, girdi.away, seed, girdi.config)
6. Sonuç kaydı                      matches (skor, istatistik, engine_input, konum örnekleri)
                                    match_events (olay listesi)
                                    fixtures.status = 'played' (seed ve girdi artık açıklanır)
7. İstemci                          GET /api/matches/:fixtureId               → skor, olaylar, istatistik, seed
                                    GET /api/matches/:fixtureId/replay        → konum örnekleri
                                    GET /api/matches/:fixtureId/verification  → seed + girdi (doğrulama paketi)
```

`config` (ev sahibi avantajı vb.) `settings` tablosundan okunur ve motora parametre olarak verilir; motor veritabanını bilmez.

**Maç günü işi:** Her dakika çalışır; her maç kendi transaction'ında işlenir (`FOR UPDATE SKIP LOCKED`), bir maçtaki hata diğerlerini durdurmaz ve sonraki dakikada yeniden denenir. Kilit anında motor ayarları (`config`) girdiyle birlikte dondurulur. Oynatmadan önce girdinin özeti yeniden hesaplanıp yayımlanan özetle karşılaştırılır; tutmazsa maç oynanmaz. Doğrulama: `pnpm --filter @kagz/engine verify <doğrulama paketi.json>` iki özeti kontrol eder ve maçı yeniden oynatır.

**Sezon ve puan tablosu:** `apps/server/src/league/service.ts` › `startSeason` sezonu kurar (önceki sezon bitmiş olmalı). Kura `domain/fixture-draw.ts`'tedir: tohum yalnızca açık verilerden (sezon, kulüp listesi, önceki sezonun açıklanmış maç tohumları) türetilir ve işlem kaydına yazılır. Puan tablosu (`GET /api/standings`) shared'daki `computeStandings` ile hesaplanır; son eşitlik ölçütü sezonun kura sırasıdır. Web mock'u aynı fonksiyonu kullanır.

## Motorun girdi ve çıktısı

```ts
simulateMatch(home: EngineTeam, away: EngineTeam, seed: string, config?: Partial<EngineConfig>): MatchResult
```

**Girdi (`EngineTeam`):** `tactic` (formasyon, 11 kişilik dizilim ve roller, yedekler, takım talimatları) ve `players` (id, forma numarası, mevki, yaş, görünen özellikler). Gizli değerler (PO, GK, yaşlanma profili) motora **girmez**; maç sonucu onlara bağlı değildir. Bu yüzden `engine_input` herkese açıklanabilir ve maç yeniden oynatılabilir.

**Çıktı (`MatchResult`):**

| Alan      | İçerik                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `score`   | `{ home, away }`                                                                                                       |
| `stats`   | Topa sahip olma, şut, isabetli şut, xG, faul, korner (ev/deplasman)                                                    |
| `events`  | `MatchEvent[]`: `t` (saniye), `minute`, `type`, `side`, `playerId`, `xg`, `snapshot` (o andaki top + 22 oyuncu konumu) |
| `frames`  | `PositionFrame[]`: her 0,5 saniyede bir `{ t, ball: [x, y], home: [x0, y0, …, x10, y10], away: [...] }`                |
| `lineups` | Dizilim yuvası → oyuncu id eşlemesi                                                                                    |

**Koordinatlar:** Desimetre cinsinden tamsayı. `x` 0–1050 (sahanın boyu), `y` 0–680 (eni). Ev sahibi her zaman `x = 1050` yönüne hücum eder (devre değişimi görsel katmanda yapılabilir). Oyuncu dizileri dizilim yuvası sırasındadır (0 = kaleci).

**Rastgelelik:** `seed` (string) → `cyrb128` ile 128 bitlik duruma çevrilir → `xoshiro128**`. Olaylar ve görsel hareket (topun bölge içindeki noktası, oyuncu canlılık gürültüsü) **ayrı RNG akışları** kullanır; konum örnekleme sıklığı ya da hareket hesabı değişse bile skor değişmez.

**Hareket (yalnızca görsel):** Maç olaylarla oynandıktan sonra `movement.ts` topun izinden (`Keyframe`: vuruş, taşıma, duran top) yarım saniyelik adımlarla 22 oyuncunun ve topun hareketini hesaplar: her oyuncu hedefine hız, ivme ve yorgunluk sınırıyla koşar (ışınlanma yok). Kareler (`frames`) ve olay anlık görüntüleri (`snapshot`) buradan gelir. `recordFrames: false` iken adım adım hareket yapılmaz, olay anlarında oyuncular hedef konumlarındadır (denge simülasyonu hızlı kalsın diye). Motor kararını top izindeki noktaya göre verir; ekrandaki top o noktadan uzak kalmasın diye iz oyuncuya göre yazılır: açık oyunda top, onu alan oyuncunun dizilişte durduğu yere en yakın noktaya gelir (`actions.ts` › `footSpot`), kesilen pas motorun kestiği noktada kesilir ve pasör, alıcı topa varabilecek olana kadar bekler (`drift.test.ts`: kararların %9'undan azında top >15 m uzakta).

**Ceza sahasında topun yeri:** Top rakip ceza sahasında bir oyuncunun ayağına geldiğinde yeri olay akışından çekilir (`zones.ts` › `boxSpot`: kaleyi görme açısının alandaki sırası; kaleyi aynı açıyla gören yerlerden oyuncuya en yakını) ve bir sonraki aksiyonu çekimin yerine o seçer: ortada, kaleyi gören oyuncu vurur; yanda ya da köşede kalan pas verir ya da çalım atar. Sıra tekdüze çekildiği için pas, çalım ve şut oranları aynı kalır; şutun xG geometri çarpanı da aynı dağılımdan gelir (`boxGeometry`), gol dengesi değişmez.

**Kimlikten bağımsızlık:** Motor oyunculara içeride dizilim yuvası indeksiyle erişir, id ve isimleri yalnızca çıktıya etiket olarak koyar. Adalet testi bunu doğrular.

**Sürüm:** `MatchResult.meta.engineVersion` (`ENGINE_VERSION`, `packages/engine/package.json` ile aynı). Model değişince aynı seed farklı maç üretebilir; maçı yeniden oynatarak doğrulamak için maçın hangi sürümle oynandığı bilinmeli.

### Motorun içi

| Dosya           | Görevi                                                                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `zones.ts`      | Saha bölge modeli: topa sahip takımın bakışından 5 bant (kendi ceza sahası … rakip ceza sahası) × 3 koridor. Dışarıya 3×3 |
| `team.ts`       | Takım durumu ve oyuncu seçimi: topu kim alır, kim müdahale eder (formasyon yuvasının yeri, rol, talimat; kimlik değil)    |
| `selector.ts`   | Olay seçici: topa sahip oyuncunun aksiyonu (pas, uzun top, çalım, orta, şut)                                              |
| `modifiers.ts`  | Olasılık çarpanları: özellik ve talimat farkları başarı oranlarını (odds) çarpar; saf fonksiyonlar                        |
| `model.ts`      | Bütün katsayılar ve rol eğilimleri tek tabloda                                                                            |
| `counters.ts`   | Taktiklerin birbirini kesmesi: pres, savunma hattı, genişlik, hava hakimiyeti, kontra (`tacticStrength` ile ölçeklenir)   |
| `condition.ts`  | Oyuncu durumu: maç içi kondisyon düşüşü, günün formu, maç içi moral, maç seviyesi kayması (saf fonksiyonlar)              |
| `actions.ts`    | Aksiyonun sonucu: başarı, top kaybı, faul, kart, penaltı, sakatlık, duran top, şut sonucu, nadir olaylar; olay kaydı      |
| `shape.ts`      | Takım şekli: topa ve talimata göre yuvanın yeri (oyuncu seçimi ve görsel hareket aynı formülü kullanır)                   |
| `positions.ts`  | Topun izi (`Keyframe`), saha ölçüleri, vuruş hızları (yalnızca görsel)                                                    |
| `movement.ts`   | 2 Hz ataletli oyuncu ve top hareketi, duran top dizilişleri (yalnızca görsel, sonucu etkilemez)                           |
| `ratings.ts`    | Maç sonu: asist, oyuncu puanları (1–10), maçın oyuncusu (olaylardan; sonucu etkilemez)                                    |
| `difficulty.ts` | Gol zorluk puanı (0–100): düşük xG, mesafe, açı, çalım, vuruş tipi                                                        |
| `simulate.ts`   | Maç döngüsü ve çıktı                                                                                                      |

**Maç seviyesi:** Maç başında iki ilk 11'in ortalama özelliği referans seviyeyle (`MODEL.level`, dengeli başlangıç kadrolarının ortalaması) karşılaştırılır, fark bütün oyuncuların etkin özelliklerinden çıkarılır (`team.ts` › `setMatchLevel`). Böylece her karşılaştırma rakibe görelidir: lig toptan güçlense ya da zayıflasa gol ve beraberlik oranı kaymaz, güçlü takım zayıfa karşı yine güçlüdür. Oyuncu hareketi (hız) görünen özellikleri kullanır.

Denge ölçümü: `pnpm --filter @kagz/engine sim --matches 10000` (varsayılan 4 dengeli takım setinin ortalaması; gol, beraberlik, şut, xG, pas isabeti, faul, korner, kart, nadir olaylar), `--league mixed` (bot güçlerinde karışık lig, güç farkına göre sonuçlar), `--no-subs`. Taktik tipleri tablosu: `pnpm --filter @kagz/engine sim --archetypes --matches 12000 [--strength 1]`. Şüpheli an avcısı: `pnpm --filter @kagz/engine decisions --matches 2000 [--json]` (her adımın kararı seçenek olasılıklarıyla `decision-log.ts` › `recordDecisions` içinde kaydedilir, konum kaydıyla birleştirilir; maçı değiştirmez).

Sezon analizi: `pnpm --filter @kagz/engine season <sezon.jsonl> --out <rapor.md>`. Oynanmış maçların **kaydını** (olaylar, konumlar, puanlar) inceler. Oyuncu kararı kayıtta olmadığı için motorun o maçtaki hesabı aynı sürümle yeniden çıkarılır (eski sürüm git geçmişinden yüklenir) ve yalnızca kayıtla birebir aynıysa kullanılır. Rapor: gerçek futbolla kıyas, güç ve özelliklerin sahaya yansıması, mevki ve rol, şüpheli kararlar, taktikler, gelişim. `apps/web/scripts/season-3d.ts` (komut dosyanın başında) aynı anı motor, kayıt ve 3D'nin çizdiği yer olarak karşılaştırır. Dökümü `src/cli/season-export.sql` alır (`-v since=<gün>`; yalnızca okur). Döküm gizli değer içerir, **repoya girmez**; ligi sıfırlamadan önce alınır.

## Gizli değer kuralı

- Veritabanı: `players` tablosu `potential`, `growth_rate`, `aging_profile` sütunlarını içerir.
- Sunucu içinde oyuncu `PlayerInternal` tipindedir. API'ye çıkmadan önce `toPublicPlayer()` ile `PlayerPublic`'e çevrilir; potansiyel yerine `potentialRange: { min, max }` döner.
- `PlayerPublicSchema` `.strict()`'tir ve yanıtlar bu şemayla parse edilir; fazladan alan hata verir. Bir test, yanıt JSON'unda gizli alan adlarının geçmediğini kontrol eder.
- Admin paneli de gizli değerleri varsayılan olarak göstermez (Faz 2+; açılırsa `audit_log`'a yazılır).

## Commit-reveal akışı

1. **Commit:** Fikstür oluşturulurken her maç için `seed` üretilir. `seed_hash = sha256(seed)` fikstürle birlikte herkese açık döner; `seed` sunucuda gizli kalır.
2. **Simülasyon:** Maç günü işi maçı bu seed ile oynatır.
3. **Reveal:** Maç `played` olunca `seed` API'de görünür. Herkes `sha256(seed) === seed_hash` kontrolünü yapıp, `engine_input` ve `seed` ile `simulateMatch`'i çalıştırarak aynı sonucu alabilir.

4. **Günün formu:** Her oyuncunun o maçtaki formu aynı seed'den türetilir (`sha256("kagz-day-form:v1\n" + seed + "\n" + playerId)` özetinin ilk 32 biti → olasılık tablosu; shared `condition.ts`). Sahibi formu maçtan önce görür ama seed'i öğrenemez; maçtan sonra doğrulama aracı bütün formları yeniden hesaplar. Form ve maça giriş kondisyonu kilit anında girdiye yazılır ve `input_hash` ile taahhüt edilir.

## Canlı maç yayını

GAME_DESIGN › Maç izleme kuralları; sözleşme `packages/shared/src/live.ts`.

1. **Simülasyon:** Maç günü işi (her dakika) saati gelen maçı ~1 dakika önce dondurulmuş girdiyle oynatır; sonuç, olaylar ve konumlar kaydedilir, fikstür `live` olur, `matches.live_started_at` maç saatidir. Sonuç bu andan yayın bitene kadar hiçbir API yanıtına girmez; oyunculara etkisi (`matches.aftermath`: sakatlıklar, maç sonu kondisyonu; kartlar olaylardan) bekletilir.
2. **Ortak saat:** `liveMatchTime(başlangıç, hız değişiklikleri, gol anları)` sunucuda ve istemcide aynı fonksiyondur (1x'te 1 gerçek saniye = 3 maç saniyesi, her golde 2 saniye duraklama). Hız değişiklikleri `matches.live_speed_changes`'te kalıcıdır.
3. **Oda** (`apps/server/src/live/rooms.ts`): süreç içi; her 500 ms'de izleyenlere `state` (değiştiyse) ve saatin en çok 30 maç saniyesi ilerisine kadar `events` / `frames` gönderir (SSE, `GET /api/matches/:id/live`). Hız kuralları saf fonksiyondur (`live/speed.ts`): 2x isteği yalnızca rakibin onayıyla geçer, her taraf 1x'e döndürebilir, seyirci hız seçemez. Bekleyen istek ve bağlantılar bellektedir (tek sunucu kopyası varsayılır).
4. **Yayın sonu:** Saat maçın sonuna varınca `finishLiveFixture` oyunculara etkiyi işler ve fikstürü `played` yapar (reveal); oda `finished` bildirir. İzleyen yoksa ya da sunucu yeniden başladıysa aynı fonksiyonu maç günü işi çağırır (iki kez çağrılması zararsız).

Yayınsız kip (`runMatchday` varsayılanı; testler, `pnpm seed`): maç oynatıldığı anda `played` olur.

## Denge değerleri ve denetim kaydı

- `settings` tablosu: `key` (metin) → `value` (jsonb). Kod önce tabloya bakar, yoksa `apps/server/src/settings/defaults.ts` içindeki varsayılanı kullanır.
- `audit_log`: `actor_user_id`, `action`, `target`, `before`, `after`, `created_at`. Migration'daki tetikleyici `UPDATE` ve `DELETE`'i reddeder (append-only). Her admin uç noktası `writeAudit()` çağırır.

## Yapay zeka spiker

- **Sağlayıcı arayüzü** (`apps/server/src/ai/provider.ts`): `AiClient.complete({ model, system, prompt, maxOutputTokens })` → metin, belirteç sayıları, ücret ve yanıt belirteç sınırında kesildiyse `truncated` (OpenRouter'da `finish_reason: "length"`; akıl yürüten modelde sınır düşünmeye gittiyse metin boş gelir). `commentator.ts` › `generate` kesilen yanıtı bir kez, iki kat sınırla yeniden ister; iki isteğin ücreti de `ai_requests`'e yazılır. Tek bağdaştırıcı `openrouter.ts` (OpenRouter'ın OpenAI uyumlu ucu, `fetch` ile); yeni sağlayıcı aynı arayüzü uygular. Testler `test/ai.ts`'teki sahte istemciyi kullanır, ağa çıkmaz.
- **Anahtar** yalnızca `OPENROUTER_API_KEY` ortam değişkenindedir: veritabanına, yanıta, kayıtlara yazılmaz. Panel yalnızca tanımlı olup olmadığını görür.
- **Tek kapı** (`ai/commentator.ts` › `generate`): spiker ve özellik açık mı, anahtar var mı, aylık sınır doldu mu diye bakar; gönderdiği her isteği (hata dahil) `ai_requests` tablosuna yazar. Aylık harcama bu tablodan toplanır (ay, lig saat dilimine göre). Hata fırlatmaz: üretim yoksa oyun aynen devam eder.
- **Ayarlar** (model, karakter, aylık sınır, açık özellikler) `settings` tablosunda `commentator` anahtarındadır; denge ayarları listesinde görünmez, `PUT /api/admin/commentator` ile gerekçeli değişir (`commentator.update` işlem kaydı). Varsayılanı `settings/defaults.ts` › `COMMENTATOR_DEFAULTS`.
- Dil modeline gizli oyuncu değerleri gönderilmez: istemi kuran kod yalnızca herkese açık veriyi kullanır.
- **Maç anlatımı** (`ai/commentary.ts`, saf kısmı `ai/match-commentary.ts`): BullMQ'da ayrı `commentator` kuyruğu her 2 dakikada kesinleşmiş ve anlatımı olmayan maçları yazar (dil modeli isteği uzun sürebilir; maç günü işini bekletmez). Satır önce `match_commentaries`'e `working` olarak alınır (iki işçi aynı maçı yazmaz; 15 dakikada bitmeyen yeniden alınır), sonra `ready` ya da `failed` (deneme hakkı kaldıysa yeniden denenir). Yanıt doğrulanır: yalnızca istemdeki olaylara, olay başına bir satır; yeniden istendiği halde belirteç sınırında kesilen yanıt yarım anlatım olarak yazılmaz, deneme sayılır; yalnızca son denemede tamamlanmış satırlar kurtarılır. Model saklama sınırını aşarsa metin cümle ortasında kesilmez (`ai/text.ts` › `clipText`; haber ve sosyal akışta da). Sayılar `commentator.generation` ayarında.
- **Haberler** (`ai/news.ts`, istemler `ai/news-prompts.ts`): aynı iş anlatımdan sonra maç raporlarını, bütün maçları biten haftanın manşetini ve (açık artırma sürüyorsa) transfer dedikodusunu yazar; `news` tablosuna `source: "ai"`. Aynı haber iki kez yazılmasın diye `ai_news`'te iş kaydı (`matchReport:<maç>`, `headline:<sezon>:<hafta>`, `transferRumor:<sezon>:<hafta>`). Dedikoduya teklif verenin kimliği hiç gitmez.
- **Basın toplantısı röportajı:** kilit geçince cevaplanmış toplantılar (`press_questions`) aynı işle `interview` haberi olur; modele soru ve seçilen hazır cevabın metni gider, puan ve moral gitmez.
- **Model karşılaştırması:** `pnpm --filter @kagz/server ai:compare [--models a,b] [--fixture id] [--out dosya.md]` oynanmış bir maçı aynı istemle birkaç modele yazdırır; spikerin ayarına ve anlatımına dokunmaz, harcamaya `comparison` olarak yazılır.

## Sesli lobiler

- `apps/server/src/voice/livekit.ts`: LiveKit (`livekit-server-sdk`) bağdaştırıcısı: oda token'ı (JWT; `canPublish` yalnızca konuşabilene, `canPublishSources` mikrofon + ekran görüntüsü), odadaki kişi sayısı, çıkarma, ekran paylaşımını durdurma (izin yalnızca mikrofona iner, görüntü susturulur), açık odaların listesi ve oda silme. `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` yalnızca sunucuda; istemci yalnızca adresi ve kısa ömürlü token'ı alır. Testler sahte sunucu verir (`AppDeps.voice`).
- `voice/rooms.ts`: lig odası her zaman açık; maç odası `voice.matchRoomOpenMinutes` önce açılır, maç kesinleştikten (`matches.finished_at`) `voice.matchRoomCloseMinutes` sonra kapanır; kesinleşmeyen (takılan) maçın odası başlama anından `voice.matchRoomMaxMinutes` sonra kapanır. Kapanan maç odası LiveKit'te de silinir: dakikalık maç günü işi (`jobs/matchday.ts`, son adım) `closeEndedMatchRooms`'u çağırır; LiveKit'te açık duran maç odalarından odası artık açık olmayanlar silinir, içeridekilerin bağlantısı kesilir (bu veritabanında olmayan maçın odasına dokunulmaz). Çıkarılanlar `voice_kicks`'te, işlem kaydında `voice.kick`. LiveKit sunucusu repo dışında kurulur.

## Kimlik doğrulama

- E-posta + şifre (argon2id), `sessions` tablosunda rastgele token, `kagz_session` httpOnly çerezi.
- Açık kayıt ve e-postayla şifre sıfırlama yok: admin tek kullanımlık bağlantı üretir (`POST /api/admin/invites`), kişi `/invite/:token` adresinde şifresini belirler (`/api/auth/invites/:token`, `…/accept`). `invites` tablosunda kodun yalnızca sha256 özeti durur; süre `auth.inviteTtlHours`.
- Roller: `player`, `admin`. `/api/admin/*` uçları `requireAdmin` ile korunur.
- Admin iki faktörlü doğrulama (TOTP, RFC 6238): giriş herkes için e-posta + şifredir; `access: "admin"` uçları ayrıca oturumun kodla doğrulanmış olmasını ister (`sessions.totp_verified_at`, geçerlilik `auth.totpSessionHours`). Kurulum ve doğrulama `/api/auth/totp/*` (shared `totp.ts`). Gizli anahtar veritabanında şifreli durur (AES-256-GCM, anahtar `SESSION_SECRET`'tan türetilir); kullanılan kod yeniden geçmez (`users.totp_last_step`), denemeler sınırlıdır. `ADMIN_TOTP_REQUIRED` (varsayılan true, üretimde kapatılamaz) kurulumu zorunlu kılar. Telefon kaybında sunucuda `pnpm --filter @kagz/server totp:reset <e-posta>`.

## Tam sezon provası

`apps/server/src/rehearsal/season.rehearsal.ts` bir sezonu yayındaki akışla baştan sona oynatır (`pnpm --filter @kagz/server rehearsal`; her gece ve elle `.github/workflows/rehearsal.yml`). Özellik testleri tek tek doğru olan parçaların aylar süren bir sezonda birlikte bozulmasını göremez; prova bunu arar.

- **Kurulum:** geçici veritabanı, 4 menajerli kulüp, `startSeason` eksikleri 8 botla doldurur. Saat sahtedir (`Date`), veritabanı gerçektir. Saat gerçek andan başlar ve yalnızca ileri gider.
- **Akış:** saat altı saatlik adımlarla, maç günlerinde kilit, yayın öncesi ve başlama anlarına uğrayarak ilerler; her adımda maç günü işi yayındaki gibi (`runMatchday(db, { broadcast: true })`) bir kez çalışır. Sezon kapanınca ödüller açıklanana kadar sürer, sonra 2. sezon başlatılır ve ilk iki haftası oynanır.
- **Menajerler:** biri taktiğini bir kez kaydedip bırakır (sakatlık, ceza, satış, emeklilikte kayıtlı dizilim onarılır), ikisi transfer dönemlerinde aynı oyunculara üst üste teklif verir, biri oyuncusunu satışa koyar.
- **Denetimler:** maç günü işinin hiçbir adımı hata vermez; sezonun bütün resmi maçları oynanır ve her birinin kaydı vardır; sezon bir kez kapanır; puan tablosu kendi içinde tutarlıdır; kupanın şampiyonu vardır; kapanan dönemde açık oyuncu kalmaz ve satılan oyuncu kazananındır; her kulübün bütçesi hareketlerinin toplamıdır; forma numaraları kulüpte tekildir; 2. sezon başında her A takımı en az `league.squadMin` kişidir.
- **Uç taraması:** sezonun yedi anında (sezon öncesi, canlı maç, devre arası, sezon kapandıktan sonra, ödüllerden sonra, 2. sezon öncesi ve içinde) sözleşmedeki bütün GET uçları bir menajer ve bir admin olarak çağrılır. Sunucu her yanıtı şemasından geçirdiği için o andaki gerçek veriyle sözleşmeye uymayan yanıt 500 verir; 5xx provayı kırar. Menajere dönen yanıtlarda gizli oyuncu alanı aranır.
- Tohumlar rastgeledir (her gece başka bir sezon). Hata veren maçın tohumu ve anı raporda yazar; sonunda ölçümlerin özeti (süre, maç ve teklif sayıları, gol ortalaması, veritabanı boyutu) basılır.
