# CLAUDE.md

Bu dosya, bu repoda çalışan her Claude oturumu için kalıcı bağlamdır. Her oturumda bu kurallara uy.

## Proje özeti

**KAGZ Süper Lig**, tarayıcıdan ve telefondan oynanan kapalı bir arkadaş futbol menajerlik ligi (12 kişiyle başlar, 20–25'e çıkabilir). Her kullanıcı bir kulüp yönetir: kadro, taktik, açık artırmayla transfer, PAF (genç) takım, antrenör, stadyum. Maçlar sunucuda belirli saatlerde (haftada 2–3 maç günü) kendi yazdığımız olay tabanlı, olasılıklı ve deterministik bir motorla simüle edilir. Kullanıcı canlı oynamaz; maçtan önce taktiğini kaydeder.

- **Arayüz dili Türkçe**, kod (değişken, fonksiyon, dosya adları) **İngilizce**. Kod yorumları ve belgeler Türkçe olabilir.
- Oyun kuralları ve sayıları için **tek kaynak** [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md).
- Yapılacak işler ve sırası: [`docs/ROADMAP.md`](docs/ROADMAP.md). Biten görevler ve kapanan notlar [`docs/ROADMAP_ARCHIVE.md`](docs/ROADMAP_ARCHIVE.md)'dedir: her oturumda okunmaz, bir konunun geçmişi gerektiğinde aranır.
- Mimari ve veri akışı: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Kimlik → alan eşlemesi

| Kişi     | GitHub / git kullanıcısı | Alan                                        | ROADMAP etiketi |
| -------- | ------------------------ | ------------------------------------------- | --------------- |
| Halit    | `demirhalit50`           | Frontend (`apps/web`)                       | `[F]`           |
| Hamıbıra | `berat4144`              | Backend + motor                             | `[B]`           |
| Burak    | `drone34kk-max`          | 3D tasarım (3D tekrar, modeller, animasyon) | `[3D]`          |

Alan, `git config user.name` / `user.email` ve `gh api user` çıktısından belirlenir. Eşleşme yoksa ya da tablo eksikse **kullanıcıya sorulur** ve öğrenilen kullanıcı adı bu tabloya eklenir.

ROADMAP etiketi işi kimin yapacağını gösterir, klasörü değil: `[F] (sunucu)` Halit'e atanmış bir sunucu işidir (bkz. **Klasör sahipliği › Halit'e atanan sunucu işleri**); `[B] (web)` ve `[B] (sözleşme)` Hamıbıra'ya atanmış web ve `packages/shared` işleridir (bkz. **Klasör sahipliği › Hamıbıra'ya atanan web işleri**); `[3D]` Burak'ın 3D işidir, `[3D] (web)` ve `[3D] (sunucu)` gibi etiketler ona atanmış başka işlerdir (bkz. **Klasör sahipliği › Burak'ın 3D klasörleri**).

## Senkronizasyon (KATI KURAL — herkes için otomatik)

Üç kişi (ve üç ayrı Claude) aynı repoda paralel çalışır. "Diğer taraf", işin dokunduğu klasörün ya da özelliğin sahibi olan öbür kişidir. Aşağıdaki adımlar **sorulmadan, her seferinde** uygulanır; atlanması kural ihlalidir.

**A. Oturum başında** (SessionStart hook'u `scripts/session-sync.mjs` ile özetini bağlama koyar; hook çalışmadıysa elle yapılır):

1. `git fetch --prune origin`; çalışma ağacı temizse ve `main`'deysen `git pull --ff-only`.
2. `main`'e son oturumdan beri giren commit'ler (`git log --oneline -15 origin/main`) ve açık PR'lar (`gh pr list`) gözden geçirilir.
3. `docs/ROADMAP.md` okunur. Diğer tarafın birleşen işleri senin işini etkiliyorsa (özellikle `packages/shared` değişiklikleri) kullanıcıya kısaca söylenir.

**B. Bir göreve başlamadan önce:**

1. Güncel `origin/main`'den yeni branch açılır: `git switch -c feat/<alan>-<konu> origin/main` (`fix/`, `chore/` da olur). `main` üzerinde asla commit atılmaz.
2. Görevin dokunduğu yerler **okunur**: ilgili `packages/shared` şemaları ve `contract.ts`, diğer tarafın aynı özellik için yazdığı kod (ör. frontend görevi için ilgili sunucu rotası, backend görevi için ilgili web sayfası ve mock'u), ilgili ROADMAP Notları. Diğer tarafın değişikliği bir uyumsuzluk, eksik ya da fırsat gösteriyorsa plana yazılır.
3. Diğer tarafın açık bir PR'ı aynı dosyalara dokunuyorsa, plan gösterilirken bu belirtilir.

**C. Çalışırken ve bitirirken:**

1. PR açmadan önce `git fetch` + `git rebase origin/main` (çatışma varsa çözülür, testler yeniden koşar).
2. `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` geçer.
3. ROADMAP kutusu aynı PR'da `- [x]` yapılır.
4. Branch push'lanır ve `gh pr create` ile PR açılır (`.github/pull_request_template.md` doldurulur). `packages/shared` değiştiyse başlığa `[shared]` eklenir ve diğer taraf reviewer olarak eklenir.
5. **Birleştirme (Halit kararı):** Her Claude **kendi** PR'ını CI yeşil olunca kullanıcıya sormadan birleştirir (`gh pr merge <no> --squash --delete-branch`, ardından yerel `main` güncellenir). Birleştirmeden önce kendisi inceler: diff'e son bir kez bakar, branch `origin/main`'e göre güncel mi, diğer tarafın açık PR'larıyla aynı dosyalara dokunuluyor mu. **Onay beklenmez, bilgi verilir:** Claude gerekli gördüğü kararı kendisi verir, sonra kullanıcıya kısaca ne yaptığını ve nedenini söyler. Şu durumlarda bilgi ayrıca açıkça verilir (PR açıklamasında, diğer taraf `@kullanıcı` ile etiketlenerek ve kullanıcıya verilen özette):
   - `packages/shared`'da mevcut bir şema ya da uç geriye uyumsuz değişiyorsa (alan silme, yeniden adlandırma, zorunlu yeni alan); diğer tarafın etkilenen kodu ROADMAP Notlar'a `@B:` / `@F:` / `@3D:` ile yazılır,
   - GAME_DESIGN'da ayrıntısı olmayan bir oyun verisi (ör. mevkiye göre rol listesi) seçildiyse.

   Yalnızca ciddi bir risk görülürse (veri kaybı, güvenlik, gizli değerin istemciye sızması, `main`'in bozulması) birleştirmeden önce kullanıcıya sorulur. CI kırmızıysa düzeltilir, birleştirilmez. Diğer tarafın PR'ı birleştirilmez.

**D. ROADMAP bakımı (gerektikçe, sorulmadan):**

- Bir görev beklenenden büyükse alt maddelere bölünebilir; bağımlılık ya da sıra sorunu fark edilirse **Notlar**'a yazılır.
- Diğer tarafın işine bağımlı bir şey çıkarsa Notlar'a `@B:` / `@F:` / `@3D:` önekiyle yazılır.
- Faz kapsamı, görev eklenip çıkarılması ya da "Bitti sayılır" ölçütleri **kullanıcıya sorulmadan değiştirilmez**.
- Yeni not `ROADMAP.md` › Notlar › **Son notlar**'ın sonuna yazılır. Kapanan not (iş yapıldı, karar verildi) ve işaretli görev, metni değiştirilmeden `docs/ROADMAP_ARCHIVE.md`'ye taşınabilir; ayrı PR gerekmez.

**E. Verimlilik (token ve zaman; herkes için):**

1. Tarayıcı kontrolünde sayfa önce **metin olarak** okunur (`read_page`, `get_page_text`, `find`). Ekran görüntüsü yalnızca görünümün kendisi önemliyse alınır: telefon boyutunda bir iki tane, küçük ölçekte.
2. **CI beklenmez:** PR açılınca CI arka planda izlenir, bu sırada sıradaki görevin okumasına geçilir; CI bitince birleştirilir.
3. **PR açıklaması kısa tutulur:** Ne / Neden / Nasıl test edildi / Shared değişikliği, her biri birkaç satır. Şablonun boş kalan bölümleri silinir.
4. **Minik belge düzeltmeleri** (yazım, tablo satırı, küçük not) ayrı PR açılmaz; sıradaki görevin PR'ına eklenir. Kural değişiklikleri bundan hariçtir.

## Çalışma kuralları

1. **Her oturumun başında** yukarıdaki Senkronizasyon A adımları yapılır. İlgili bir kural veya sayı gerekiyorsa `docs/GAME_DESIGN.md`'nin ilgili bölümü okunur.
2. **"Sıradaki görevimi yap" denince:**
   - Kullanıcının alanı **Kimlik → alan eşlemesi** tablosundan belirlenir. Emin değilsen sor.
   - ROADMAP'te en erken açık fazdaki, o alana ait **ilk işaretlenmemiş** görev seçilir. (`[B][F]` görevlerde yalnızca kendi tarafın yapılır.)
   - Senkronizasyon B adımları yapılır, ardından kısa bir plan gösterilir (hangi dosyalar, hangi testler, açık sorular, diğer tarafın ilgili değişiklikleri). **Onaydan sonra** uygulanır.
3. **Görev bitince:** Senkronizasyon C adımları uygulanır. PR açıklaması: ne, neden, nasıl test edildi, shared değişikliği var mı.
4. **Kapsam dışına çıkılmaz.** Sonraki fazlardan bir şey gerekiyorsa uygulanmaz; ROADMAP'in **Notlar** bölümüne yazılır.
5. **Kural uydurulmaz.** GAME_DESIGN.md ile çelişen ya da orada olmayan bir oyun kuralı veya sayı gerekiyorsa kullanıcıya sorulur. Geçici bir değer şart ise `settings` varsayılanı olarak eklenir, `TODO(design)` ile işaretlenir ve sorulur.
6. **Frontend backend'i beklemez.** Henüz olmayan uçlar için önce `packages/shared` sözleşmesine şema eklenir (diğer tarafa bilgi verilerek), ardından `apps/web/src/mocks` içinde MSW mock'u yazılır.
7. **Ekleme yapmadan önce mevcut desenlere bak.** Yeni bir uç, sayfa, tablo ya da motor modülü eklemeden önce benzerini bul ve aynı yapıyı izle.

## Değişmez kurallar

1. **Gizli değerler asla istemciye gitmez.** Oyuncunun potansiyeli (PO), gelişim katsayısı (GK) ve yaşlanma profili yalnızca sunucuda kalır. API potansiyeli yalnızca hesaplanmış bir aralık olarak döner (ör. 70–85). `packages/shared` içinde `PlayerPublic` ve `PlayerInternal` ayrıdır. API yanıt şemaları **yalnızca** `PlayerPublic` kullanır ve `.strict()`'tir. Sunucu her yanıtı şemadan geçirerek gönderir.
2. **Motor deterministiktir.** Tüm rastgelelik `packages/engine/src/rng.ts` içindeki seed'li RNG'den gelir. Motorda `Math.random()`, `Date.now()`, `new Date()` ve Node modülleri yasaktır (ESLint engeller). Aynı kadro + taktik + seed her zaman aynı sonucu verir. Motor kimliğe (id, isim, sahip) bağlı hiçbir şey yapmaz.
3. **Motor her olayda 22 oyuncunun ve topun konumunu kaydeder** ve maç boyunca **saniyede 2 kez** konum örneği üretir. 2D maç ekranı (ve ileride 3D tekrar) bu veriden çalışır.
4. **Denge değerleri koda gömülmez.** Gelişim katsayıları, gelir payları, maaş tavanı gibi sayılar `settings` tablosundan okunur. Kodda yalnızca varsayılanları bulunur (`apps/server/src/settings/defaults.ts`).
5. **Her admin işlemi `audit_log` tablosuna yazılır** (kim, ne zaman, ne yaptı, önceki ve sonraki değer). Tablo append-only'dir: veritabanı tetikleyicisi UPDATE ve DELETE'i reddeder.
6. **Mobil öncelik.** Tüm ekranlar önce 390 px genişlikte tasarlanır. Dokunma alanları en az 44×44 px. Hover'a bağlı bilgi yok. Geniş tablolar telefonda karta dönüşür. **İstisna:** maç ekranı telefonda yatay gösterilir (GAME_DESIGN > Maç izleme kuralları).
7. **Repoda yayın (deploy) ile ilgili hiçbir şey olmaz:** deploy workflow'u, sunucu adresi, SSH anahtarı, secret yok. Yayın repo dışında ve özel bir scriptle yapılır.

## Klasör sahipliği

| Klasör                   | Sahibi             | Not                                                                                                                                          |
| ------------------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`               | Halit (frontend)   | İstisnalar: Burak'ın 3D klasörleri ve Hamıbıra'ya atanan web işleri (aşağıda)                                                                |
| `apps/server`            | Hamıbıra (backend) | İstisna: Halit'e atanan sunucu işleri (aşağıda)                                                                                              |
| `apps/web` 3D klasörleri | Burak (3D)         | `src/features/goal3d`, `src/pages/Goal3DPage.tsx`, `public/3d`, `scripts/build-3d*.mjs`, `scripts/build-crowd.mjs` (aşağıda)                 |
| `packages/engine`        | Hamıbıra (backend) | Saf TypeScript, dış bağımlılık yok                                                                                                           |
| `packages/shared`        | Ortak              | Onay beklenmez: PR başlığında `[shared]`, diğer taraf etiketlenir ve reviewer eklenir. Geriye uyumsuz değişiklik ROADMAP Notlar'a da yazılır |
| `docs/`                  | Ortak              | GAME_DESIGN.md yalnızca kullanıcı isteğiyle değişir                                                                                          |

Başkasının klasöründe değişiklik gerekiyorsa yapılmaz (Claude'lar aynı dosyaları değiştirip çakışmasın diye; istisnalar aşağıda); ROADMAP Notlar'a `@B:` / `@F:` / `@3D:` ile yazılır ve kullanıcıya söylenir.

### Burak'ın 3D klasörleri (Hamıbıra kararı, 2026-12-17)

Burak çoğunlukla 3D tasarımla ilgilenir: 3D gol tekrarı ve maç özeti, oyuncu ve seyirci modelleri, animasyonlar, stadyum. ROADMAP'te `[3D]` ile işaretli işler onundur; arada başka işler de ona atanabilir (`[3D] (web)`, `[3D] (sunucu)` …).

- **Klasörleri:** `apps/web/src/features/goal3d/`, `apps/web/src/pages/Goal3DPage.tsx`, `apps/web/public/3d/` (modeller, dokular, `CREDITS.md`), `apps/web/scripts/build-3d.mjs`, `build-3d-mixamo.mjs`, `build-crowd.mjs`. Halit ve Hamıbıra buraya dokunmaz; gerekirse Notlar'a `@3D:` yazar. 3D kaynak ve karar belgesi `docs/3D_ASSETS.md`'yi Burak güncel tutar (`docs/` ortaktır).
- **Ortak dosyalara yalnızca bağlama satırı eklenir:** 3D'yi açan rota ve düğmeler Halit'in dosyalarındadır (`App.tsx`, `features/match/MatchReport.tsx`, `features/goal-of-week/GoalOfWeek.tsx`). Bu dosyalara dokunan PR'da Halit etiketlenir.
- **3D'nin verisi motordan gelir:** tekrar, motorun konum kaydından ve `packages/shared` şemalarından çalışır. Motor değişikliği gerekiyorsa Notlar'a `@B:` yazılır; `packages/shared` değişikliği ortak kuralla (`[shared]` başlık, diğer taraflar etiketlenir) yapılır.
- **Başka alana atanan işlerde** o klasörün kuralları geçerlidir; klasörün sahibi PR'da etiketlenir ve reviewer eklenir.
- **Lisans:** repoya giren her model, doku, animasyon ve ses `public/3d/CREDITS.md`'ye kaynağı ve lisansıyla yazılır. Yalnızca repoda tutulmasına izin veren lisanslar (ör. CC0) girer; Mixamo gibi ham dosyası paylaşılamayan kaynaklar repoya girmez (bkz. `docs/3D_ASSETS.md`).
- Web kuralları aynen geçerlidir: mobil öncelik (telefonda akıcı açılır; model ve dokular `build-3d.mjs` desenindeki gibi sıkıştırılır), Türkçe arayüz, hover'a bağlı bilgi yok, mevcut testlerin deseni (`goal3d/*.test.ts(x)`).
- **Kimlik:** Burak (Burak Coşkun) GitHub'da `drone34kk-max`'tir (Halit bildirdi, 2026-12-17). PR'larda bu adla etiketlenir; 3D klasörlerine dokunan PR'larda reviewer eklenir.

### Hamıbıra'ya atanan web işleri (Halit kararı, 2026-12-04)

ROADMAP'te `[B] (web)` ve `[B] (sözleşme)` ile işaretli işler Hamıbıra'nındır: dalgalı transfer dönemi, e-posta (davet, hatırlatma, duyuru, tercihler) ve avcıyla doğrudan anlaşma. Sözleşme, sunucu, ekran ve mock'u tek elden yapar.

- Hamıbıra bu işler için `apps/web`'de **serbestçe** çalışır (ortak dosyalar dahil: menü, `hooks/queries.ts`, `mocks/handlers.ts`, `lib/features.ts`). Çakışmalar PR'da çözülür; `apps/web`'e dokunan PR'da Halit etiketlenir.
- Web kuralları aynen geçerlidir: mobil öncelik (390 px, 44×44 dokunma), Türkçe arayüz, TanStack Query + `@kagz/shared` istemcisi, MSW mock'u, mevcut desenler (ör. avcı ekranı için `features/coach`).

### Halit'e atanan sunucu işleri (Hamıbıra kararı, 2026-12-02)

ROADMAP'te `[F] (sunucu)` ile işaretli işler `apps/server`'da olsa da Halit'indir: haftanın golü, kulüp müzesi, iddia (maç öncesi ve canlı) ile jeton, kara market (kozmetik ve trol). Diğer sunucu işleri ve motor Hamıbıra'da kalır.

- **Kod yeri:** iş kuralları `apps/server/src/social/`, uçlar `apps/server/src/routes/` altında özelliğe göre ayrı dosyalarda (`goal-of-week.ts`, `museum.ts`, `betting.ts`, `market.ts` gibi), tablolar `apps/server/src/db/schema-social.ts`'de. Testler mevcut desenle (`*.test.ts`, `*.int.test.ts`).
- **Ortak dosyalara yalnızca bağlama satırı eklenir:** `app.ts` (rota kaydı); `db/client.ts` ve `drizzle.config.ts` (sosyal şemanın eklenmesi, bir kez); `settings/defaults.ts` (kendi önekiyle: `goalOfWeek.*`, `betting.*`, `market.*` …); `jobs/matchday.ts` (maç ya da hafta bitince `social/`'daki bir fonksiyonu çağıran tek satır); `routes/news.ts` (yalan haber damgası: listeyi `withFakeNewsStamps`'ten geçiren çağrı, Halit kararı 2026-12-02). Bu dosyalara dokunan PR'da Hamıbıra etiketlenir.
- **Hamıbıra'nın diğer kodu ve motor değiştirilmez;** dışa açık fonksiyonları çağrılabilir. Değişiklik gerekiyorsa ROADMAP Notlar'a `@B:` yazılır.
- **Migration'lar sıralı numaralıdır:** birleştirmeden önce rebase edilir; bu arada `origin/main`'e yeni migration girdiyse kendi migration'ı silinip `pnpm --filter @kagz/server db:generate` ile yeniden üretilir.
- Sunucu kuralları aynen geçerlidir: gövde Zod ile doğrulanır, yanıt shared şemasıyla `parse` edilir, gizli değerler sızmaz, admin işlemleri `audit_log`'a yazılır, denge sayıları `settings`'ten okunur.

### Hamıbıra'nın bekleyen işlerini Halit'in yapması (Halit kararı, 2026-12-06)

ROADMAP Notlar'da `@B:` ile bekleyen ve Halit'in istediği sunucu ve motor işlerini (sakat oyuncu, otomatik oyuncu değişikliği, canlı kondisyon, gol krallığı ucu, kura tuzu, sakatlık zamanla, analist sunucusu) Halit'in Claude'u yapar. Sunucu ve motor kuralları aynen geçerlidir; her PR'da Hamıbıra etiketlenir ve reviewer eklenir. Motor değişikliğinde denge ve adalet testleri koşar, gerekiyorsa motor sürümü artırılır.

## Kod stili

- TypeScript strict (`noUncheckedIndexedAccess` dahil). `any` yerine `unknown` + Zod.
- Biçim: Prettier (100 sütun, çift tırnak). Lint: ESLint flat config (`eslint.config.js`).
- Dosya adları: kebab-case veya bileşenler için PascalCase (`SquadTable.tsx`).
- Shared şemaları `XxxSchema`, tipler `type Xxx = z.infer<typeof XxxSchema>`.
- Sunucu: her uç gövdeyi Zod ile doğrular, yanıtı shared'daki yanıt şemasıyla `parse` eder.
- Web: veri çekme yalnızca TanStack Query + `@kagz/shared` istemcisi ile. Renkler Tailwind tema değişkenlerinden (`bg-surface`, `text-muted` vb.).
- Motor: saf fonksiyonlar, giriş ve çıkış serileştirilebilir JSON.

## Komutlar

```bash
pnpm install
docker compose up -d          # Postgres + Redis
pnpm db:migrate               # migration'ları uygula
pnpm seed                     # 12 kulüp, 240 oyuncu, fikstür, admin
pnpm dev                      # web (5173) + server (3000)

pnpm lint
pnpm typecheck
pnpm test                     # tüm paketler (motor denge + adalet testleri dahil)
pnpm --filter @kagz/engine test
pnpm --filter @kagz/web e2e       # Playwright duman testleri (yerelde; Postgres + Redis açık, migrate yapılmış; veritabanını sıfırlar)
pnpm --filter @kagz/server rehearsal   # tam sezon provası (dakikalar sürer; TEST_DATABASE_URL tanımlı, geçici veritabanında)
pnpm --filter @kagz/engine sim --matches 10000
pnpm --filter @kagz/engine decisions --matches 2000   # şüpheli an avcısı: mantıksız kararlar + gerçek futbol kıyası
pnpm --filter @kagz/server db:generate   # şema değişince yeni migration
```

Web'i mock API ile çalıştırmak için `.env` içinde `VITE_API_MODE=mock`, gerçek sunucu için `VITE_API_MODE=real`.
