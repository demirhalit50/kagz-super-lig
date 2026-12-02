# KAGZ Süper Lig

Arkadaşlar arası, tarayıcıdan ve telefondan oynanan kapalı bir futbol menajerlik ligi. Her kullanıcı bir kulüp yönetir; maçlar sunucuda, kendi yazdığımız deterministik bir motorla belirli saatlerde simüle edilir.

- Oyun kuralları: [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)
- Yol haritası: [`docs/ROADMAP.md`](docs/ROADMAP.md)
- Mimari: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Katkı: [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md)
- Claude oturumları için kalıcı bağlam: [`CLAUDE.md`](CLAUDE.md)

## Gereksinimler

- Node.js 20.11+ (22 önerilir)
- pnpm 9 (`npm i -g pnpm@9` ya da `corepack enable`)
- Docker (PostgreSQL ve Redis için). Yalnızca frontend üzerinde çalışacaksan gerekmez: mock API yeterli.

## Kurulum

```bash
pnpm install
cp .env.example .env          # Windows: copy .env.example .env
docker compose up -d          # PostgreSQL 16 + Redis 7
pnpm db:migrate               # migration'ları uygula
pnpm seed                     # 12 kulüp, 240 oyuncu, 132 maçlık fikstür, admin kullanıcı
pnpm dev                      # web: http://localhost:5173  server: http://localhost:3000
```

İpuçları:

- `pnpm seed --reset --play 2` → veriyi sıfırlar ve ilk 2 haftayı hemen oynatır (maç ekranını gerçek veriyle görmek için).
- Admin girişi: `.env` içindeki `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`.

### Yalnızca frontend (backend olmadan)

`.env` içinde `VITE_API_MODE=mock` (varsayılan) iken web, [MSW](https://mswjs.io) ile sahte bir API kullanır. Sahte veri gerçek motor ve oyuncu üreticiyle üretilir.

```bash
pnpm install
pnpm --filter @kagz/web dev
```

Gerçek sunucuya bağlanmak için `VITE_API_MODE=real` yap; Vite `/api` isteklerini `VITE_API_URL` adresine (varsayılan `http://localhost:3000`) yönlendirir.

## Klasör yapısı

```
packages/
  shared/    Ortak tipler, Zod şemaları, API sözleşmesi, tip güvenli fetch istemcisi
  engine/    Maç motoru: seed'li RNG, oyuncu üretici, simulateMatch, CLI (bağımlılık yok)
apps/
  server/    Fastify + Drizzle (PostgreSQL) + BullMQ (Redis)
    drizzle/ SQL migration'ları
  web/       React + Vite + Tailwind + shadcn/ui, PWA, MSW mock'ları
docs/        Tasarım, yol haritası, mimari, katkı rehberi
```

## Sık kullanılan komutlar

| Komut                                                  | Ne yapar                                                                                      |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `pnpm dev`                                             | Web ve sunucuyu birlikte başlatır                                                             |
| `pnpm lint` / `pnpm format`                            | ESLint / Prettier                                                                             |
| `pnpm typecheck`                                       | Tüm paketlerde TypeScript kontrolü                                                            |
| `pnpm test`                                            | Tüm testler (motor denge ve adalet testleri dahil)                                            |
| `TEST_DATABASE_URL=… pnpm --filter @kagz/server test`  | Sunucu testleri gerçek veritabanında (Postgres gerekli; `.env`'de de verilebilir)             |
| `pnpm --filter @kagz/engine sim --matches 10000`       | Toplu maç simülasyonu ve denge raporu                                                         |
| `pnpm --filter @kagz/engine test`                      | Yalnızca motor testleri                                                                       |
| `pnpm --filter @kagz/engine verify <paket.json>`       | Oynanmış maçı doğrular: özetler, formlar, yeniden oynatma (`…/verification` paketi)           |
| `pnpm --filter @kagz/engine tactics`                   | Ayrıntılı taktik talimatlarının bedel ölçümü (talimatlı / talimatsız puan farkı)              |
| `pnpm db:generate`                                     | Şema değişince yeni migration üretir                                                          |
| `pnpm --filter @kagz/server totp:reset <e-posta>`      | Adminin iki faktörlü doğrulamasını sıfırlar (telefon kaybı); işlem kaydına yazılır            |
| `pnpm --filter @kagz/server ai:compare [--models a,b]` | Spiker modellerini aynı maçla karşılaştırır (`OPENROUTER_API_KEY` gerekir; harcamaya yazılır) |
| `pnpm db:migrate`                                      | Migration'ları uygular                                                                        |
| `pnpm seed [--reset] [--play N]`                       | Geliştirme verisi                                                                             |

## Yayın

Repoda yayın (deploy) ile ilgili hiçbir şey yoktur. Yayın ayrı ve özel bir scriptle yapılır.
