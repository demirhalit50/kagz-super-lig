# CLAUDE.md

Bu dosya, bu repoda çalışan her Claude oturumu için kalıcı bağlamdır. Her oturumda bu kurallara uy.

## Proje özeti

**KAGZ Süper Lig**, tarayıcıdan ve telefondan oynanan kapalı bir arkadaş futbol menajerlik ligi (12 kişiyle başlar, 20–25'e çıkabilir). Her kullanıcı bir kulüp yönetir: kadro, taktik, açık artırmayla transfer, PAF (genç) takım, teknik direktör, stadyum. Maçlar sunucuda belirli saatlerde (haftada 2–3 maç günü) kendi yazdığımız olay tabanlı, olasılıklı ve deterministik bir motorla simüle edilir. Kullanıcı canlı oynamaz; maçtan önce taktiğini kaydeder.

- **Arayüz dili Türkçe**, kod (değişken, fonksiyon, dosya adları) **İngilizce**. Kod yorumları ve belgeler Türkçe olabilir.
- Oyun kuralları ve sayıları için **tek kaynak** [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md).
- Yapılacak işler ve sırası: [`docs/ROADMAP.md`](docs/ROADMAP.md).
- Mimari ve veri akışı: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Çalışma kuralları

1. **Her oturumun başında** `docs/ROADMAP.md` okunur. İlgili bir kural veya sayı gerekiyorsa `docs/GAME_DESIGN.md`'nin ilgili bölümü okunur.
2. **"Sıradaki görevimi yap" denince:**
   - Kullanıcının alanı belirlenir: Halit → `[F]` (frontend). Backend geliştiricisi → `[B]` (backend + motor). Emin değilsen sor.
   - ROADMAP'te en erken açık fazdaki, o alana ait **ilk işaretlenmemiş** görev seçilir. (`[B][F]` görevlerde yalnızca kendi tarafın yapılır.)
   - Kısa bir plan gösterilir (hangi dosyalar, hangi testler, açık sorular). **Onaydan sonra** uygulanır.
3. **Görev bitince:**
   - Testler yazılır ve `pnpm lint`, `pnpm typecheck`, `pnpm test` geçer.
   - ROADMAP'teki kutu `- [x]` yapılır.
   - İş ayrı bir branch'te (`feat/…`, `fix/…`, `chore/…`) commit'lenir.
   - Pull request açıklaması hazırlanır (ne, neden, nasıl test edildi, shared değişikliği var mı).
4. **Kapsam dışına çıkılmaz.** Sonraki fazlardan bir şey gerekiyorsa uygulanmaz; ROADMAP'in **Notlar** bölümüne yazılır.
5. **Kural uydurulmaz.** GAME_DESIGN.md ile çelişen ya da orada olmayan bir oyun kuralı veya sayı gerekiyorsa kullanıcıya sorulur. Geçici bir değer şart ise `settings` varsayılanı olarak eklenir, `TODO(design)` ile işaretlenir ve sorulur.
6. **Frontend backend'i beklemez.** Henüz olmayan uçlar için önce `packages/shared` sözleşmesine şema eklenir (iki tarafın onayıyla), ardından `apps/web/src/mocks` içinde MSW mock'u yazılır.
7. **Ekleme yapmadan önce mevcut desenlere bak.** Yeni bir uç, sayfa, tablo ya da motor modülü eklemeden önce benzerini bul ve aynı yapıyı izle.

## Değişmez kurallar

1. **Gizli değerler asla istemciye gitmez.** Oyuncunun potansiyeli (PO), gelişim katsayısı (GK) ve yaşlanma profili yalnızca sunucuda kalır. API potansiyeli yalnızca hesaplanmış bir aralık olarak döner (ör. 70–85). `packages/shared` içinde `PlayerPublic` ve `PlayerInternal` ayrıdır. API yanıt şemaları **yalnızca** `PlayerPublic` kullanır ve `.strict()`'tir. Sunucu her yanıtı şemadan geçirerek gönderir.
2. **Motor deterministiktir.** Tüm rastgelelik `packages/engine/src/rng.ts` içindeki seed'li RNG'den gelir. Motorda `Math.random()`, `Date.now()`, `new Date()` ve Node modülleri yasaktır (ESLint engeller). Aynı kadro + taktik + seed her zaman aynı sonucu verir. Motor kimliğe (id, isim, sahip) bağlı hiçbir şey yapmaz.
3. **Motor her olayda 22 oyuncunun ve topun konumunu kaydeder** ve maç boyunca **saniyede 2 kez** konum örneği üretir. 2D maç ekranı (ve ileride 3D tekrar) bu veriden çalışır.
4. **Denge değerleri koda gömülmez.** Gelişim katsayıları, gelir payları, maaş tavanı gibi sayılar `settings` tablosundan okunur. Kodda yalnızca varsayılanları bulunur (`apps/server/src/settings/defaults.ts`).
5. **Her admin işlemi `audit_log` tablosuna yazılır** (kim, ne zaman, ne yaptı, önceki ve sonraki değer). Tablo append-only'dir: veritabanı tetikleyicisi UPDATE ve DELETE'i reddeder.
6. **Mobil öncelik.** Tüm ekranlar önce 390 px genişlikte tasarlanır. Dokunma alanları en az 44×44 px. Hover'a bağlı bilgi yok. Geniş tablolar telefonda karta dönüşür.
7. **Repoda yayın (deploy) ile ilgili hiçbir şey olmaz:** deploy workflow'u, sunucu adresi, SSH anahtarı, secret yok. Yayın repo dışında ve özel bir scriptle yapılır.

## Klasör sahipliği

| Klasör            | Sahibi                | Not                                                                                              |
| ----------------- | --------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/web`        | Halit (frontend)      |                                                                                                  |
| `apps/server`     | Backend geliştiricisi |                                                                                                  |
| `packages/engine` | Backend geliştiricisi | Saf TypeScript, dış bağımlılık yok                                                               |
| `packages/shared` | Ortak                 | Değişiklikler **iki tarafın onayıyla**. PR açıklamasında belirtilir, diğer taraf bilgilendirilir |
| `docs/`           | Ortak                 | GAME_DESIGN.md yalnızca kullanıcı isteğiyle değişir                                              |

Başkasının klasöründe değişiklik gerekiyorsa yapılmaz; not edilir ve kullanıcıya söylenir.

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
pnpm --filter @kagz/engine sim --matches 10000
pnpm --filter @kagz/server db:generate   # şema değişince yeni migration
```

Web'i mock API ile çalıştırmak için `.env` içinde `VITE_API_MODE=mock`, gerçek sunucu için `VITE_API_MODE=real`.
