# Katkı Rehberi

## Branch adlandırma

| Önek     | Ne için                               | Örnek                     |
| -------- | ------------------------------------- | ------------------------- |
| `feat/`  | Yeni özellik                          | `feat/web-squad-screen`   |
| `fix/`   | Hata düzeltme                         | `fix/engine-offside-zone` |
| `chore/` | Araç, bağımlılık, yapılandırma, belge | `chore/ci-cache`          |

Branch adı kısa ve kebab-case olur. Mümkünse alanı içerir (`web`, `server`, `engine`, `shared`).

`main` her zaman çalışır durumdadır. Doğrudan `main`'e commit atılmaz; her iş pull request ile girer.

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
