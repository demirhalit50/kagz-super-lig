# Katkı Rehberi

## Branch adlandırma

| Önek     | Ne için                               | Örnek                     |
| -------- | ------------------------------------- | ------------------------- |
| `feat/`  | Yeni özellik                          | `feat/web-squad-screen`   |
| `fix/`   | Hata düzeltme                         | `fix/engine-offside-zone` |
| `chore/` | Araç, bağımlılık, yapılandırma, belge | `chore/ci-cache`          |

Branch adı kısa ve kebab-case olur. Mümkünse alanı içerir (`web`, `server`, `engine`, `shared`).

`main` her zaman çalışır durumdadır. Doğrudan `main`'e commit atılmaz; her iş pull request ile girer.

## Günlük akış (iki kişi paralel çalışırken)

Bu akış `CLAUDE.md` > **Senkronizasyon** bölümünde katı kural olarak yazılıdır; Claude oturumları onu kendiliğinden uygular. Oturum başında `.claude/settings.json` içindeki SessionStart hook'u `scripts/session-sync.mjs`'i çalıştırır (fetch, temiz `main`'de ff-only pull, son commit'ler, açık PR'lar).

```bash
git fetch --prune origin
git switch -c feat/web-<konu> origin/main     # her iş için yeni branch
# ... çalış, commit'le ...
git fetch && git rebase origin/main            # PR'dan önce güncelle
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test
git push -u origin HEAD
gh pr create --fill                            # şablonu doldur
```

İşe başlamadan önce görevin dokunduğu yerler okunur: ilgili `packages/shared` şemaları, diğer tarafın aynı özellik için yazdığı kod ve ROADMAP Notları.

## Pull request'ler

- **Küçük ve odaklı:** Bir PR, ROADMAP'teki tek bir göreve (ya da onun bir parçasına) karşılık gelir.
- Açıklamada şunlar bulunur:
  - **Ne:** Hangi ROADMAP görevi, ne değişti.
  - **Neden:** Gerekiyorsa GAME_DESIGN.md'deki ilgili bölüm.
  - **Nasıl test edildi:** Eklenen testler, elle denenenler.
  - **Shared değişikliği:** Var mı? Varsa hangi şemalar.
  - **Notlar:** Sonraki fazlara ertelenenler.
- CI (lint, typecheck, test) yeşil olmadan birleştirilmez.
- ROADMAP'teki kutu aynı PR'da işaretlenir.

## Commit mesajı biçimi

[Conventional Commits](https://www.conventionalcommits.org/) benzeri:

```
<tür>(<kapsam>): <kısa özet, emir kipinde>

<isteğe bağlı gövde: neden ve nasıl>
```

- **tür:** `feat`, `fix`, `chore`, `docs`, `test`, `refactor`
- **kapsam:** `web`, `server`, `engine`, `shared`, `ci`, `docs`
- Örnek: `feat(engine): şut olayına xG hesabı ekle`

## packages/shared değişiklikleri

`packages/shared` frontend ile backend arasındaki sözleşmedir.

1. Şema değişikliği gerekiyorsa **önce diğer tarafa haber verilir** (grup mesajı ya da PR açıklamasında etiket).
2. Mümkünse shared değişikliği ayrı ve küçük bir PR'da girer.
3. Var olan alanları kaldırmak ya da anlamını değiştirmek iki tarafın açık onayını ister. Yeni isteğe bağlı alan eklemek daha az risklidir ama yine de bildirilir.
4. Gizli değer kuralı: `PlayerInternal`'a eklenen hiçbir alan `PlayerPublic`'e ya da bir yanıt şemasına taşınmaz.

## Yayın

Repoda yayınla ilgili hiçbir şey yoktur: deploy workflow'u, sunucu adresi, SSH anahtarı ya da secret eklenmez.
