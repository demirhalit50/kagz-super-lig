# Yol Haritası

Kural ve sayıların tek kaynağı [`GAME_DESIGN.md`](./GAME_DESIGN.md) dosyasıdır. Bu dosya **ne yapılacağını ve hangi sırayla** söyler.

**Etiketler:** `[F]` frontend (Halit, `apps/web`), `[B]` backend + motor (`apps/server`, `packages/engine`), `[S]` ortak (`packages/shared`, iki tarafın onayıyla).

**Kurallar:**

- Fazlar sırayla ilerler. Bir fazın kapsamı başka bir faza taşınmaz.
- "Sıradaki görevimi yap" → kullanıcının alanındaki ilk işaretlenmemiş kutu seçilir (bkz. [`CLAUDE.md`](../CLAUDE.md)).
- Görev bitince kutu `- [x]` yapılır, gerekiyorsa altına kısa bir not düşülür.
- Bir görev sırasında sonraki fazdan bir ihtiyaç çıkarsa **Notlar** bölümüne yazılır, uygulanmaz.
- Her iş güncel `origin/main`'den açılan bir branch'te yapılır ve PR ile girer; kutu aynı PR'da işaretlenir (bkz. `CLAUDE.md` > Senkronizasyon).
- Büyüyen bir görev alt maddelere bölünebilir. Diğer tarafı bekleyen ya da etkileyen konular **Notlar**'a `@F:` / `@B:` önekiyle yazılır. Faz kapsamı ve "Bitti sayılır" ölçütleri yalnızca kullanıcı onayıyla değişir.

---

## Faz 0 – İskelet

### Kök ve ortam

- [x] [B] pnpm workspaces, ortak tsconfig (strict), ESLint + Prettier, `.gitignore`, `.editorconfig`
- [x] [B] `docker-compose.yml` (PostgreSQL, Redis; LiveKit yorum satırı), `.env.example`
- [x] [B] ESLint kuralı: motorda `Math.random`, `Date.now`, `new Date`, Node modülleri yasak

### packages/shared

- [x] [S] Özellik (Attributes), oyuncu (`PlayerPublic` / `PlayerInternal`), kulüp, taktik, fikstür, maç, maç olayı, konum karesi tipleri ve Zod şemaları
- [x] [S] API uç noktası sözleşmesi (yol, yöntem, istek ve yanıt şeması)
- [x] [S] Sözleşmeden tip güvenli `fetch` istemcisi

### packages/engine

- [x] [B] Seed'li RNG (xoshiro128\*\*) ve testleri
- [x] [B] Oyuncu üretici (Türkçe isimler, mevkiye göre özellikler, PO çan eğrisi, GK, yaşlanma profili, kişilik)
- [x] [B] `simulateMatch(home, away, seed)` taslağı: 3×3 bölge, topa sahip olma, olay seçimi, olay listesi, 2 Hz konum örnekleri
- [x] [B] CLI: `pnpm --filter @kagz/engine sim --matches 10000`
- [x] [B] Denge testi (1.000 maçta ortalama gol 2–3) ve adalet testi (kimlik değişimi sonucu değiştirmez)

### apps/server

- [x] [B] Fastify uygulaması, `/health`, ortam değişkeni doğrulaması
- [x] [B] Drizzle şeması ve ilk migration (tüm temel tablolar, `audit_log` append-only tetikleyicisi)
- [x] [B] Kimlik doğrulama: e-posta + şifre (argon2), oturum çerezi, `player` / `admin` rolü, `/admin` rol kontrolü (TOTP: TODO)
- [x] [B] Örnek uçlar: kulüp listesi, kulüp + kadro (public tip), taktik kaydetme, fikstür, maç sonucu ve olayları
- [x] [B] `settings` okuyucu (DB değeri, yoksa koddaki varsayılan) ve `audit_log` yazıcı
- [x] [B] BullMQ maç günü işi iskeleti, commit-reveal seed
- [x] [B] `pnpm seed`: 12 kulüp × 20 oyuncu, çift devreli fikstür, bir admin

### apps/web

- [x] [F] Vite + React + Tailwind + shadcn/ui, koyu tema, Inter + Space Grotesk, PWA manifest ve service worker
- [x] [F] Mobilde alt sekme çubuğu, masaüstünde yan menü; sayfa iskeletleri (Ana sayfa, Kulübüm, Taktik, Fikstür, Maç detayı, Admin)
- [x] [F] MSW mock API ve `VITE_API_MODE=mock|real` geçişi
- [x] [F] Kadro ekranı: mobilde kart, masaüstünde tablo
- [x] [F] Maç ekranı iskeleti: 2D saha, konum örneklerini oynatma, anlatım akışı, topa sahip olma ve xG şeridi, 1x/2x/4x, "Sonuca atla"

### CI ve belgeler

- [x] [B] GitHub Actions: install, lint, typecheck, test (yayın işi yok)
- [x] [S] README, CLAUDE.md, ARCHITECTURE.md, CONTRIBUTING.md, ROADMAP.md

**Bitti sayılır:** Kurulum komutları çalışır, testler geçer, kadro ekranı mock ve gerçek API ile görünür.

---

## Faz 1 – Maç motoru

- [x] [B] Saha bölge modeli, topa sahip olma ve olay seçici (pas, dribling, şut, orta, faul, kayıp); oyuncu özellikleri ve taktik ayarları olasılık çarpanı olarak
  - Motor 0.1.0: 5 bant × 3 koridor (çıktı yine 3×3), oran (odds) çarpanları, rol eğilimleri. 10.000 maç: 2,77 gol, %24,6 beraberlik, 26 şut, gol/xG 1,01
- [x] [B] Maç içi kondisyon (yaşla ve presle hızlanan düşüş), moral, kart, sakatlık, ev sahibi avantajı (GAME_DESIGN › Oyuncu durumu, Nadir olaylar)
  - [x] Maç içi yorulma, maça giriş kondisyonu, günün formu, maç içi moral; dakika başı kondisyon çıktısı (`MatchReplay.condition`)
  - [x] Kart, sakatlık, penaltı, kendi kalesine gol, kaleci hatası (yeni olay türleri: shared). Motor 0.3.0: maç başı ~3,4 sarı, ~0,12 kırmızı, ~0,27 penaltı, ~0,05 kendi kalesine gol, ~0,04 kaleci hatası, ~0,24 sakatlık
- [x] [B] Taktiklerin birbirini kesmesi (yüksek hat – hızlı forvet, yoğun pres – kondisyon, geniş oyun – hava hakimiyeti, derin blok – kontra); orta büyüklük, `settings` ayarı, taktik tipleri arası bedel ölçümü
  - Motor 0.4.0: yüksek hat (hapseder / arkası ve hız yarışı), yoğun pres (zayıf tekniğe ve kısa pasa karşı güçlü, kondisyonla zayıflar), genişlik (dar savunmaya karşı orta, merkez zor), hava hakimiyeti, derin blok + kontra; güç `settings` › `engine.tacticStrength`. 6 taktik tipi tablosunda her tipin kaybettiği bir karşılık var; doğru karşı taktik ~0,2 puan/maç (≈ 7–8 kazanma puanı). Ölçüm: `pnpm --filter @kagz/engine sim --archetypes`
- [x] [B] Oyuncu değişikliği ve "geride kalırsak / öne geçersek" senaryo taktikleri
  - Motor 0.5.0: senaryo talimatları (geride `losing`, önde `winning`, eşitlikte asıl taktik; geçişte `tacticChange`); oyuncu değişikliği en fazla 5 (sakatlık hemen, senaryo listesi dakikası gelince, 60'tan sonra kondisyonu 65'in altına düşen oyuncu; bir hak sakatlık için saklanır), takım başına ~2,7 değişiklik. Shared: `Tactic.substitutions`, `MatchLineups.bench`, `substitution` / `tacticChange` olayları. Motor varsayılanı kapalı, sunucu açık oynatır
- [x] [B] xG, oyuncu puanları, maçın oyuncusu, her gol için zorluk puanı
  - Motor 0.6.0: şut noktası (bölge içinde) ve mesafe/açıya göre xG; oyuncu puanı 1–10 (ort. ~6,6, maçın oyuncusu ~8,3, maçların ~%12'sinde 9+); maçın oyuncusu; asist (gol olayının `targetPlayerId`'si, gollerin ~%77'si); gol zorluk puanı 0–100 (`MatchEvent.difficulty`, penaltı 5, en zor %3 70+). Sunucu kaydedip maç detayında döndürüyor
- [x] [B] Saniyede 2 konum örneği ve olay kaydı (gerçekçi hareket: oyuncular bölgelerine ve topa göre konumlanır)
  - Motor 0.7.0: maç bittikten sonra topun izinden yarım saniyelik adımlarla ataletli hareket (`movement.ts`; ışınlanma yok). Azami hız hız özelliğinden (≈5,2–9 m/s), ivme çeviklikten; top ayaktayken dripling ne kadar iyiyse o kadar az yavaşlar; yorgunluk yavaşlatır. Topu taşıyan topla ilerler, pası alacak oyuncu önceden boşa koşar, top alıcının yetişebileceği yere iner; topa en yakın savunmacı (yoğun preste iki kişi) baskıya çıkar; hücumcular son savunmacının gerisinde kalır. Ölü topta oyuncular sıradaki duran topa dizilir (santra, korner, penaltı, serbest vuruşta 9,15 m, kale vuruşu), top yerine taşınır. Takım şekli tek kaynak: `shape.ts` (motor ve görsel aynı formül). Sonuçlar 0.6.0 ile birebir aynı (240 maçta skor, olay, istatistik, puan aynı). `recordFrames: false` (denge simülasyonu, testler, web'deki hızlı skor) adım adım hareket hesaplamaz; olay konumları hedef dizilişten gelir. Süre: kareli ~50 ms/maç, karesiz ~15 ms/maç
- [x] [B] Denge hedefleri: maç başına 2,5–2,8 gol, yaklaşık %25 beraberlik. Adalet testi geçer
  - Motor 0.8.0: **maç seviyesi**: her karşılaştırma rakibe göreli; iki ilk 11'in ortalaması referansa kaydırılır (`MODEL.level`), lig toptan güçlense de gol oranı kaymaz (test: iki takımın bütün özellikleri 1 artınca maç birebir aynı). Taktik tipi ince ayarı, xG ~%2 düşük. CLI 10.000 maç (4 dengeli set, oyuncu değişikliği açık): **2,60 gol, %25,7 beraberlik**, ev/ber/dep 45/26/29, şut 25,7, gol/xG 1,03 (kendi kalesine gol ve kaleci hatası şut sayılmaz). Karışık lig (`--league mixed`, bot güçleri 45–70): 2,78 gol, %22,4 beraberlik; 13+ MY farkta güçlü takım %69 G / %17 B / %14 M. Taktik tipleri 1,32–1,45 (önce 1,26–1,48), her tipin kaybettiği bir karşılık var. Adalet testleri geçiyor
- [x] [F] 2D maç ekranı: motor çıktısını (JSON) oynatır, noktalar akıcı kayar
- [x] [F] Maç ekranı panelleri: anlatım akışı, topa sahip olma ve xG şeridi, 5 dakikalık baskı grafiği, kondisyon çubukları (%60 altı sarı), hız seçimi, sonuca atla

**Bitti sayılır:** CLI'dan 10.000 maç denge hedeflerinde, maç ekranı gerçek motor çıktısını oynatıyor.

---

## Faz 2 – Temel oyun döngüsü

- [x] [B] Kimlik doğrulama, kulüp, kadro ve taktik API'leri; taktik maçtan 1 saat önce kilitlenir (teslim etmeyen son taktiğini oynar)
  - Taktik kilidi: kulübün sıradaki maçına `league.tacticLockMinutes` (60) kala ya da maç başladıysa, maç oynanana kadar kayıt 409 `tactic_locked` (`details: { fixtureId, locksAt }`); ertelenen maç kilitlemez. Kayıtta ilk 11 ve yedek yalnızca A takımdan (400). Maç günü son taktik oynar; kadrodan çıkan oyuncunun yuvası doldurulur, formasyon/talimat/roller korunur (`repairTactic`). Oyuncu profili ucu (`GET /players/:playerId`, sezon sezon MY). Hatalı giriş sınırı: e-posta başına 5, IP başına 20 / 15 dk → 429 `too_many_attempts` (`Retry-After`). Sunucu testleri gerçek Postgres'te (CI'da servis, yerelde `TEST_DATABASE_URL`)
- [ ] [B] Çift devreli fikstür üretimi (eksik takımlar bot), puan tablosu ve eşitlik kuralları (averaj, atılan gol, ikili maçlar)
- [ ] [B] Maç günü işi: commit-reveal seed, simülasyon, sonuçların ve olayların kaydı
- [ ] [B] `settings` tablosu ve temel admin uçları (sezon başlatma, fikstür, maç erteleme ve yeniden oynatma), her işlem `audit_log`'a
- [ ] [B] Admin girişinde TOTP iki faktörlü doğrulama
- [x] [F] Giriş ekranı
- [x] [S] Davet / şifre belirleme bağlantısı sözleşmesi (admin bağlantı üretir, kullanıcı şifresini belirler)
- [ ] [B] Tek kullanımlık davet bağlantıları: üretme (admin, `audit_log`'a), doğrulama, şifre belirleme; süre sınırı
- [x] [F] "Şifreni belirle" ekranı ve admin panelinde "Davet bağlantısı oluştur"
- [x] [F] Kadro ekranı (ilk 11, yedekler, oyuncu kartı)
- [x] [F] Taktik ekranı: formasyon, roller, takım talimatları, senaryo taktikleri; mobilde dokun-seç, masaüstünde sürükle-bırak
  - [x] Formasyon, ilk 11 ve yedekler (dokun-seç, sürükle-bırak, otomatik doldur, kaydet)
  - [x] Roller, takım talimatları, senaryo taktikleri
- [x] [F] Fikstür, puan tablosu, maç raporu
- [x] [F] Herkese açık işlem kaydı sayfası
- [x] [S] Ortak canlı izleme sözleşmesi: maç odası, ortak saat, 2x isteği ve onayı (iki tarafın onayıyla)
- [ ] [B] Canlı maç yayını: sunucu saatiyle senkron oynatma, 2x isteği/onayı, 1x'e dönüş (GAME_DESIGN > Maç izleme kuralları)
- [x] [F] Canlı maç izleme: ortak saate bağlanma, 2x isteği gönderme/onaylama ekranı
- [x] [F] Temel admin paneli
- [ ] [B][F] Süper admin düzeltme araçları: hata durumunda oyuncu (ve gerekirse kulüp) verisini düzenleme; her değişiklik önceki/sonraki değerle herkese açık işlem kaydına düşer ve değiştirilemez (Halit isteği)
  - [x] [F] Oyuncu düzeltme: Admin > Oyuncular sekmesi, sözleşme (`adminUpdatePlayer`) ve mock
  - [ ] [B] Oyuncu düzeltme sunucu ucu (`PUT /admin/players/:playerId`)
  - [x] [F] Kulüp verisi düzeltme: Admin > Düzeltme sekmesinde "Kulübü düzenle", sözleşme (`adminUpdateClub`) ve mock
  - [ ] [B] Kulüp düzeltme sunucu ucu (`PUT /admin/clubs/:clubId`)
- [x] [S] Oyuncu durumu ve maç öncesi görünürlük sözleşmesi: kadroda günün formu ve maça giriş kondisyonu (yalnızca takım sahibine), maçtan önce rakibin dizilimi (talimatlar gizli) (GAME_DESIGN › Oyuncu durumu, Maç öncesi görünürlük)
- [ ] [B] Günün formunun doğrulanabilir üretimi ve saklanması, maçlar arası kondisyon toparlanması, rakip dizilimi ucu
- [x] [F] Kadro ve taktik ekranında günün formu ve kondisyon; maç öncesi rakibin dizilimi
- [x] [F] Senaryo oyuncu değişiklikleri ve yedekler: taktik ekranında `Tactic.substitutions` (geride / önde, çıkan–giren, en erken dakika); maç ekranı, anlatım ve raporda yedek adları (`lineups.bench`), `substitution` ve `tacticChange` olayları. Bitince mock'ta `substitutions: true`, ardından motor varsayılanı açılır
- [ ] [B][F] Admin: bot takım oluşturma, 5 güç seviyesi; sezon ortasında oluşturulan bot sonraki sezon katılır (Halit isteği, GAME_DESIGN › Lig ve sezon yapısı)
  - [x] [F] Admin > Lig > "Bot takımlar": liste ve oluşturma formu, sözleşme (`adminCreateBotClub`) ve mock
  - [ ] [B] Sunucu ucu (`POST /admin/clubs`), kadro üretimi ve sonraki sezon fikstür/kupaya katılım

**Bitti sayılır:** 12 takımlı bir lig baştan sona otomatik oynanabiliyor.

---

## Faz 3 – Gelişim ve yaşlanma

- [ ] [B] Haftalık gelişim formülü (yaş tabanı, GK, antrenman odağı, süre faktörü, TD çarpanı, potansiyele yaklaştıkça yavaşlama, küçük sapma)
- [ ] [B] Özellik bazında yaşlanma ve yaşlanma profilleri, kaleci istisnası, emeklilik, sezon sonu işleri
- [ ] [B] Büyük anlar mekaniği (önem puanı, yaş çarpanı, zayıf takım bonusu, kariyerde en fazla 2 kez) ve haber kaydı
- [ ] [B] Potansiyel aralığı hesabı (gerçek değeri içerir, ortalanmaz; genişlik hocanın oyuncu tanımasına bağlı)
- [x] [F] Antrenman odağı ekranı
- [x] [F] Oyuncu profili (sezonluk MY grafiği, potansiyel aralığı, kişilik)

**Bitti sayılır:** Arkadaşlarla ilk test sezonu başlayabilir.

---

## Faz 4 – Açık artırma ve ekonomi

- [ ] [B] Havuz üretimi, taban fiyat
- [ ] [B] Teklif ve bloke, minimum artış, son dakika uzatması, kadro ve maaş tavanı kontrolü
- [ ] [B] Havuza oyuncu koyma (%15 kesinti), serbest bırakma (tazminat), teklif almayanların silinmesi
- [ ] [B] Gelir (ortak gelir, bilet, performans primi) ve giderler, maaş tavanı, bütçe hareketleri
- [x] [F] Açık artırma ekranı (canlı güncellenen en yüksek teklif ve kalan süre, ekranın altında sabit teklif butonu)
- [x] [F] Bütçe ve finans ekranı

**Bitti sayılır:** Bir transfer dönemi baştan sona çalışıyor, bloke kuralı testlerle doğrulanmış.

---

## Faz 5 – Teknik direktör, PAF takım ve tesisler

- [ ] [B] Teknik direktör özellikleri, hoca açık artırması, sözleşme ve kovma, T çarpanı, potansiyel aralığı genişliğine etkisi, taktik uyumu
- [ ] [B] PAF kadrosu, basit PAF ligi simülasyonu, sezonluk gençler, 21 yaş kuralı, yukarı alma
- [ ] [B] Stadyum ve altyapı seviyeleri, inşaat süresi, bakım maliyeti, azalan getiri
- [x] [F] Teknik direktör ekranı
- [x] [F] PAF ekranı
- [ ] [B] PAF antrenman odağı (Halit isteği): haftalık gelişimde PAF oyuncularına kulübün PAF odağı uygulanır
- [x] [F] PAF antrenman odağı
- [x] [F] Tesis ekranı

**Bitti sayılır:** Bir kulüp hoca kiralayıp PAF'tan genç yetiştirebiliyor ve tesislerini büyütebiliyor.

---

## Faz 6 – Yapay zeka spiker ve grup botu

- [ ] [B] Sağlayıcıdan bağımsız yapay zeka arayüzü (Claude ya da GPT, ayarla seçilir), aylık harcama takibi
- [ ] [B] Maç anlatımı, haberler ve dedikodular, toplu (batch) üretim
- [ ] [B] Discord botu: maç sonuçları, spiker yorumları, haberler, günlük zincir hash'i
- [x] [F] Haber akışı
- [x] [F] Maç ekranında yapay zeka anlatımı
- [x] [F] Admin panelinde spiker ayarları

**Bitti sayılır:** Her maç günü sonunda anlatımlar ve haberler otomatik üretilip Discord'a düşüyor.

---

## Faz 7 – Sosyal özellikler

- [ ] [B] Basın toplantısı: sorular, cevap ucu, moralin motora girmesi
- [x] [F] Basın toplantısı
- [ ] [B] Derbiler: gerginlik hesabı, sezon yarılanması, doluluk ve kart etkisi, spiker
- [x] [F] Derbiler
- [ ] [B] Lig kupası: kura, takvim, uzatma ve penaltılar (motor), kupa ateşi, ödüller
- [x] [F] Lig kupası
- [ ] [B][F] Haftanın golü oylaması
  - [x] [F] Haftanın golü ekranı (adaylar, oy, kapanınca sonuç, sezonun kazananları), ana sayfa daveti, oyuncu profilinde rozet, maç tekrarına `?t=` bağlantısı; sözleşme (`getGoalOfWeek`, `voteGoalOfWeek`) ve mock
  - [ ] [B] Sunucu uçları, adayların hafta sonunda belirlenmesi, oyların saklanması, kapanışta kazanan ve haber
- [ ] [B][F] Sezon sonu ödül töreni
  - [x] [F] Ödül sayfası (dört ödül, oylama, tören), ana sayfa daveti, oyuncu profilinde rozet; sözleşme (`getSeasonAwards`, `voteAward`) ve mock
  - [ ] [B] Sunucu: adayların sezon sonunda belirlenmesi, oylar, kapanışta açıklama, kazanan için gizli PO/GK artışı, spiker haberi
- [ ] [B][F] LiveKit ile oyun içi sesli lobiler
  - [x] [F] `/voice` sayfası (lig odası, maç odaları), sayfalar arasında açık kalan ses şeridi, mikrofon aç-kapa, kendin için sessize alma, admin çıkarma; maç sayfasında katıl düğmesi; `livekit-client` bağlantısı; sözleşme (`listVoiceRooms`, `joinVoiceRoom`, `adminKickVoiceParticipant`) ve mock
  - [ ] [B] Sunucu: LiveKit token üretimi, maç odası açılış/kapanış, admin çıkarma (LiveKit RoomService), işlem kaydı; LiveKit sunucusunun kurulumu (repo dışında)

**Bitti sayılır:** Bir sezon kupası ve ödül töreniyle birlikte tamamlanıyor.

---

## Faz 8 – İleri özellikler

- [x] [F] Puskás adayları için Three.js ile 3D gol tekrarı
- [ ] [B][F] Kulüp müzesi
  - [x] [F] Müze sayfası (kupa dolabı, utanç köşesi, efsaneler, rekorlar), kulüp sayfasında kısa yol; sözleşme (`getClubMuseum`) ve mock
  - [ ] [B] Sunucu: sezonlar boyu birikmiş kupalar, oyuncu istatistikleri (ayrılanlar dahil), rekorlar
- [ ] [B][F] Tahmin ligi
- [ ] [B][F] 20+ kullanıcı için iki lig ve düşme-çıkma

---

## Notlar

Sonraki fazlar için ertelenen ihtiyaçlar buraya yazılır.

- (Faz 0) Potansiyel aralığı şimdilik sabit genişlikli bir yer tutucu ile hesaplanıyor (`apps/server/src/domain/potential.ts`). Gerçek formül Faz 3'te, hoca etkisi Faz 5'te.
- (Faz 0) Konum örnekleri `matches.positions` sütununda jsonb olarak tutuluyor. Boyut sorun olursa (Faz 1) sıkıştırma ya da ayrı tablo düşünülecek.
- (Faz 0) GAME_DESIGN'daki "zincirleme kayıt" (hash zinciri) Faz 6'daki Discord günlük hash'i ile birlikte ele alınacak; henüz bir görevi yok.
- (Faz 0) Motor taslağı: maç başı ~37 şut ve xG (~3,8) gerçek golden (~2,7) yüksekti. Faz 1 olay seçicisiyle çözüldü: ~26 şut, xG ≈ gol (ortalama kaleciye karşı; kaleci etkisi ayrı). Ayrıntılı xG (mesafe, açı, öncesindeki çalımlar) "xG, oyuncu puanları…" görevinde.
- (Faz 0) Kulüp okuma uçları (`/clubs`, `/fixtures`, `/matches`) şimdilik girişsiz açık; Faz 2'de giriş zorunlu olacak mı karar verilmeli.
- (Faz 0) Taktik kilidi (`league.tacticLockMinutes`) henüz uygulanmıyor: Faz 2.
- (Faz 0) Maç günü işi her maçı ayrı transaction'da oynatıyor; 6 maç ~2 sn. Büyük lig için paralelleştirme gerekirse Faz 2.
- (Faz 1) `MatchReplay.condition` (dakika başına 11+11 oyuncu kondisyonu, 0–100) artık gerçek: motor 0.2.0 üretiyor, sunucu `matches.condition`'a yazıyor ve tekrar ucunda döndürüyor. @F: mock'taki `mockCondition` yerine motor çıktısı (`MatchResult.condition`) kullanılabilir.
- (Faz 1) Baskı grafiği tanımı (Halit onayı): 5 dakikalık dilimde takımın rakip yarı sahadaki hücum hareketleri; şut 3, pas/uzun top/çalım/orta/korner/serbest vuruş 1.
- (Faz 2) Hesaplar: açık kayıt ve e-postayla şifre sıfırlama yok (Halit kararı). Admin tek kullanımlık davet bağlantısı üretir, kişiye WhatsApp/Discord'dan iletir; aynı bağlantı unutulan şifre için de kullanılır.
- (Faz 2) @B: Admin TOTP'si sunucuda hazır olunca giriş ekranına kod adımı eklenecek (`login` yanıtına "kod gerekli" durumu için sözleşme değişikliği gerekecek).
- (Faz 2) @B: Davet sözleşmesi `packages/shared/src/invite.ts` + `contract.ts` (`getInvite`, `acceptInvite`, `adminCreateInvite`). Bağlantı süresi `settings` › `auth.inviteTtlHours`, varsayılan **24** (Halit kararı). Beklenen hatalar: 404 `invite_not_found` (geçersiz/kullanılmış), 410 `invite_expired`, 400 `display_name_required` (kayıtsız e-posta + ad yok). `acceptInvite` oturum çerezini açar; bağlantı üretimi `audit_log`a yazılır. Kod rastgele base64url (16–128 karakter); veritabanında yalnızca hash'i tutulması önerilir. Web mock'u: `apps/web/src/mocks/handlers.ts`. Halit onayladı; Hamıbıra başlayınca gözden geçirmeli.
- (Faz 2) @B: Davetle açılan hesaba kulüp atanması bu görevin dışında (`clubId: null` başlar); admin panelinde kulüp atama ayrı bir iş olarak düşünülmeli.
- (Faz 2) @B: Kadro ekranı ilk 11 / yedekleri yalnızca **kayıtlı** taktikten gösterebiliyor; taktik yoksa düz liste ve "maçta otomatik dizilim oynar" notu çıkıyor. Web motoru yalnızca mock'larda kullanabildiği için otomatik dizilimi kendisi hesaplayamıyor. Öneri: `getTactic` yanıtına sunucunun maçta kullanacağı taktik (`resolveMatchTactic`) ve `source: "saved" | "auto"` eklensin (shared değişikliği, iki tarafın onayıyla).
- (Faz 2) @B: Formasyon tablosunun bir kopyası `packages/shared/src/formation.ts` › `FORMATION_LAYOUTS` olarak eklendi (motor shared'dan çalışma zamanında içe aktaramadığı için). `apps/web/src/mocks/formation-sync.test.ts` iki tabloyu karşılaştırır: `FORMATION_SLOTS`'u değiştirirsen shared'dakini de değiştir. Mevkiye göre roller: `POSITION_ROLES` (Halit onayı); sunucu `saveTactic`'te rolün yuvanın mevkiine uygunluğunu da doğrulayabilir.
- (Faz 2) @B: Otomatik dizilimde (`autoPickTactic`) mevki cezası küçük kalıyor: MY'si yüksek bir oyuncu sıkça mevkisi dışında oynatılıyor (mock kadroda 11'in 5'i). Bilinçli değilse ceza artırılabilir. Web'deki "Otomatik doldur" aynı ölçüyü kullanıyor.
- (Faz 2) Senaryolarda oyuncu değişikliği alanı eklendi: `Tactic.substitutions` ({ losing?, winning?: [{ outPlayerId, inPlayerId, minute? }] }, en fazla `MAX_SUBSTITUTIONS` = 5; çıkan ilk 11'den, giren yedeklerden). @F: taktik ekranı bu alanı düzenleyebilir.
- (Faz 2) @B: Puan tablosu ucu eklendi: `GET /standings` (`getStandings`, herkese açık, `?season=` isteğe bağlı) → `StandingsSchema`. Hesap shared'daki `computeStandings(clubIds, fixtures)`; sunucu da aynı fonksiyonu kullanmalı ki mock ile sonuç aynı olsun. Sıralama: puan, averaj, atılan gol, eşit kalanlar arasında ikili maç mini tablosu. TODO(design): ikili maçlar da eşitse son ölçüt GAME_DESIGN'da yok; şimdilik kulüp id'si (yalnızca deterministik olsun diye).
- (Faz 2) Maç raporu puanları artık gerçek: motor 0.6.0 `ratings` ve `playerOfTheMatchId` üretiyor, sunucu `getMatch`'te döndürüyor (eski maçlarda yok). TODO(design): puan formülü GAME_DESIGN'da yok; ağırlıklar `packages/engine/src/model.ts` › `ratings`, zorluk ağırlıkları `difficulty`. @F: mock'taki `mockRatings` yerine motor çıktısı (`MatchResult.ratings`, `playerOfTheMatchId`) kullanılabilir; asist (`goal.targetPlayerId`) ve gol zorluk puanı (`goal.difficulty`) raporda gösterilebilir.
- (Faz 1) Düzeltildi: "dengeli" başlangıç kadroları yalnızca kadro toplamını eşitliyordu; yılan dağıtımı çoğu mevkinin en iyi ilk 11 oyuncusunu 1. kulübe veriyordu (ilk 11 farkı ~10 MY, 1. kulüp eşit ligde şampiyonluğu %40 alıyordu). Artık ilk 11 gücü de eşitleniyor (fark ≤ 1 MY) ve kadrolar kulüplere seed'li kurayla dağıtılıyor. `pnpm seed` ve web mock'ları aynı üreticiyi kullanır.
- (Faz 1) TODO(design): Rol eğilimleri (`packages/engine/src/model.ts` › `ROLE_BIAS`) GAME_DESIGN'da yok; yalnızca klasik kanat (orta ↑) ve ters ayaklı kanat (içe kat, şut ↑) tanımlı. Diğer roller için küçük eğilimler seçildi (ör. hedef santrfor hava topu ↑, fırsatçı golcü şut ↑, top kazanan top kapma ve faul ↑, kanat bek ileri). Karar: ilk test sezonuna kadar olduğu gibi kalır, sonra veriye göre gözden geçirilir.
- (Faz 1) Nadir olaylar motor 0.3.0'da. Yeni olay türleri (shared, yalnızca eklendi): `yellowCard`, `redCard`, `injury`, `penalty`, `ownGoal`, `keeperError`. Kendi kalesine golde `ownGoal`'ın ardından gelen `goal` olayının `side`'ı golü kazanan takım, `playerId`'si topu kendi kalesine sokan savunmacıdır (rakip kadrodan).
- (Faz 1) @F: Maç anlatımı (`commentary.ts`) yeni olay türleri için `null` dönüyor; kart, penaltı, sakatlık, kaleci hatası ve kendi kalesine gol için metin, maç raporunda gol listesinde "(k.k.)" işareti eklenebilir. Kırmızı kart gören oyuncunun konumu atıldığı andan sonra orta çizgi hizasında kenarda. **Yapıldı (web):** kart, kırmızı kart, sakatlık, penaltı, kendi kalesine gol ve kaleci hatası anlatımı; kendi kalesine golde golü atan yerine olay anlatılır; maç raporunda "(k.k.)".
- (Faz 1) Oyuncu değişikliği motor 0.5.0'da: sakatlanan oyuncu (hak varsa) hemen değiştirilir. TODO(design): değişiklik sayıları GAME_DESIGN'da yok; plan onayındaki "kondisyon 55'in altı" eşiği ölçümde maç başı yalnızca ~0,3 değişiklik verdi (çoğu sakatlık), 65'e çekildi (takım başına ~2,7). `model.ts` › `substitutions`.
- (Faz 1) TODO(design): Taktik eşleşmelerinin katsayıları (`packages/engine/src/model.ts` › `counters`, `defence`) geçici. Taban modelde de dengeleme yapıldı: kısa pas stili isabeti artırır, uzun topu karşılamak zordur, defansif anlayış savunmayı sıkılaştırır, uzun top derin hatta zorlaşır. Motor 0.8.0 ince ayarı: taktik tipleri ortalaması 1,32 (pres + yüksek hat) ile 1,45 (direkt uzun top) arasında; karşılıklar: derin blok yüksek hattı (1,48), yüksek hat kısa pası (1,45), direkt oyun yüksek hattı (1,58), derin blok direkt oyunu, pres kısa pası yener. Yeni: hücum genişliği savunmayı açar (`counters.stretch`), uzun topun savunma hattına duyarlılığı pas stiline bağlı (`directness`: kısa paslı takım etkilenmez, direkt oynayan iki kat), kontrada uzun top doğrudan oyundur; yüksek hattın genel bedeli küçüldü (`footraceChance`, `lineSpace`, `longBall.highLine`, `behindLine`), kontra güçlendi (`counterBase`, `counterSuccess`, `counterExposure`).
- (Faz 1) @F: Yeni ayar `engine.tacticStrength` (0–2, varsayılan 1); admin panelindeki ayar listesine eklenebilir.
- (Faz 2) @B: Maç günü işi `MatchResult.injuries` (kaç maç yok) ve kırmızı kartları (`redCard` olayları) kaydedip sonraki maçlarda oyuncuyu kadro dışı bırakmalı; sarı kart birikimi kuralı GAME_DESIGN'da yok (TODO(design)).
- (Faz 2) @B: Maç günü görevinde: fikstür kilit anında `locked` durumuna geçsin (commit-reveal girdisi o anda sabitlenir); `live` durumu veritabanı enum'una canlı yayın göreviyle eklenecek (taktik kilidi ikisini de kilitli sayıyor). Sakat / cezalı oyuncunun taktiğe yazılması kayıtta da reddedilebilir.
- (Faz 2) @F: Taktik kilidi gerçek sunucuda 409 `tactic_locked` (taktik ekranı 409'u zaten "kilitli" gösteriyor); `details.locksAt` kilit anı. A takımda olmayan oyuncu (PAF dahil) kayıtta 400, `details.playerIds`. Giriş sınırı 429 `too_many_attempts` + `Retry-After` (giriş ekranı 429'u gösteriyor). Mock'taki `saveTactic` kilidi taklit etmiyor; istenirse `pressConference`'taki gibi eklenebilir.
- (Faz 2) Yayın notu: sunucu ters vekil arkasındaysa `TRUST_PROXY=true` (giriş sınırı gerçek IP'yi görsün). Giriş sınırı bellekte tutulur (tek sunucu süreci).
- (Faz 1) Denge ölçümü 8 farklı takım setinde (1.500'er maç): gol 2,48–2,84 (ort. ~2,65), beraberlik %23–26, şut ~26, gol/xG 0,95–1,04. Sonuç takımların kaleci kalitesine duyarlı; kaleci merkezi 13 (üreticinin ortalaması). → Yapıldı (motor 0.8.0): maç seviyesi kaymasıyla setler arası fark küçüldü (8 set 2,54–2,72, ort. 2,62; beraberlik %23–27); denge testi 2,45–2,85 gol ve %21–29 beraberliğe daraltıldı, karışık lig ve lig seviyesi testleri eklendi.
- (Faz 1) Bilinen: güçleri çok dağınık ligde (botlar 45–70) beraberlik ~%22 (dengeli ligde ~%25). Uyumsuz maçlar daha çok gol ve daha az beraberlik üretir; gerçek maçlarda kullanıcıların "geride kalırsak / öne geçersek" senaryo taktikleri beraberliği bir miktar artırır. Gerekirse admin `engine.xgMultiplier` ile toplam golü ayarlayabilir.
- (Faz 1) @F: Motor 0.8.0 sonuçları değiştirdi (aynı seed farklı skor); şema değişmedi. Web mock'larındaki skorlar ve maçlar değişir.
- (Faz ?) Hamıbıra isteği (2026-12-01), karar bekliyor, görev henüz eklenmedi: daha detaylı taktik seçenekleri ve rakibe göre plan. Aday liste: top kazanınca (hemen ileri / topu tut), markaj (alan / adam adama), ofsayt tuzağı, hücum yönü (sol / merkez / sağ), oyun kurulumu (kaleciden kısa / uzun degaj), sertlik (dikkatli / normal / sert), rakip bir oyuncuya yakın markaj. Her seçeneğin güçlü ve zayıf olduğu rakip tipi olacak. GAME_DESIGN, shared (`TeamInstructions`), taktik ekranı (@F) ve motor birlikte değişir.
- (Faz 1) Yapıldı (motor 0.7.0): oyuncu seçimi (`team.ts`) ve görsel hareket (`movement.ts`) takım şeklini tek kaynaktan (`shape.ts`) alıyor.
- (Faz 1) @F: Konum kareleri artık gerçek hareket (ataletli, oyuncu hızına bağlı); şema değişmedi. Kareler arasında doğrusal geçiş yeterli. Duran topta (korner, serbest vuruş, kale vuruşu, gol sonrası santra) top yerine taşınır; devre arasında oyuncular santra dizilişine konur. Olayın `snapshot`'ı iki kare arasından ara değerdir; vuruşla aynı anda olan olaylarda top vuruşun ilk anında görünebilir. `recordFrames: false` ile alınan sonuçlarda (`quickResult`) olay konumları hedef diziliştir, kareli sonuçla birebir aynı değildir.
- (Faz 1) @F: Olay türleri ve şema değişmedi. Yeni: başarısız orta ve savunulan kornerden sonra savunmanın uzaklaştırması `interception` olarak yazılıyor; pası alan oyuncunun baskı altında topu kaybetmesi `tackle`. Web mock'undaki ayar listesinde (`apps/web/src/mocks/handlers.ts`) `engine.xgMultiplier` 0,92 görünüyor; motorun yeni varsayılanı 1 (sunucu varsayılanı artık motordan okuyor). → Yapıldı: web mock'u da `DEFAULT_ENGINE_CONFIG`'den okuyor.
- (Faz 2) Yapıldı: maç günü işi motor sürümünü `matches.engine_version`'a yazıyor; commit-reveal ile yeniden oynatma aynı sürümle yapılmalı.
- (Faz 8) 3D gol tekrarı için topun yüksekliği gerekecek: `PositionFrame.ball` yalnızca [x, y]. Motor yüksekliği olay türünden (orta, uzun top, kafa vuruşu, şut) türetebilir; shared'a isteğe bağlı bir alan eklenmesi gerekir. **Şimdilik (Halit kararı):** web yüksekliği olay türünden tahmin ediyor (`apps/web/src/features/goal3d/clip.ts` › `ballHeight`). @B: motor ileride isteğe bağlı bir yükseklik verirse web onu kullanacak şekilde değiştirilir; acelesi yok.
- (Faz 6) Maç raporundaki "maçın hikâyesi" metni yapay zekâ işi; rapor ekranında yeri şimdilik yok, Faz 6'da eklenecek.
- (Faz 6) @B: Haber akışı sözleşmesi eklendi (`packages/shared/src/news.ts` + `contract.ts`): `listNews` (GET `/news?cursor&clubId&kind` → `{ items: NewsItem[], nextCursor }`, en yeniden eskiye, sayfa `NEWS_PAGE_SIZE` = 20, lig üyelerine açık). `NewsItem { id, kind, title, body, publishedAt, author, source: "ai" | "system", fixtureId, clubIds, playerIds }`; türler `matchReport`, `headline`, `transferRumor`, `interview`, `milestone` (büyük anlar; artış miktarı yazılmaz), `announcement`. Dil modeline gizli değerler (PO, GK, yaşlanma profili) gönderilmemeli. **Halit kararı (öneri):** haberler kulüp ve oyunculara bağlanır, akış "Kulübüm" ve türe göre süzülür. Mock: `apps/web/src/mocks/news.ts` (metinler SAHTE kalıplar).
- (Faz 6) @B: Maç anlatımı sözleşmesi eklendi (`packages/shared/src/ai-commentary.ts` + `contract.ts`): `getMatchCommentary` (GET `/matches/:fixtureId/commentary` → `{ fixtureId, status: "ready" | "pending" | "unavailable", author, lines: [{ seq, text }] }`, 404 `not_found`). Her satır bir olaya (`MatchEvent.seq`) bağlı, olay başına en fazla bir satır; hazır değilse satır yok. **Halit kararları (öneri):** anlatım maç günü sonunda toplu üretildiği için canlı ve oynanmamış maçta `pending` (sonuç sızmaz), canlıda kural tabanlı kısa anlatım sürer; tekrarda kullanıcı "Spiker" ile "Kısa anlatım" arasında geçer, satırı olmayan olayda kısa anlatım gösterilir; üretim başarısızsa ya da spiker kapalıysa `unavailable`. Mock: `apps/web/src/mocks/ai-commentary.ts` (metinler SAHTE kalıplar).
- (Faz 6) @B: Spiker ayarları sözleşmesi eklendi (`packages/shared/src/commentator.ts` + `contract.ts`): `adminGetCommentator` (GET `/admin/commentator` → `{ settings, usage: { month, spentUsd, requests, lastRunAt, lastError }, keys: { claude, gpt } }`) ve `adminUpdateCommentator` (PUT `/admin/commentator`, `{ settings, reason }`; 409 `provider_key_missing`, 400 `no_changes`). `settings`: `enabled`, `provider` (`claude` | `gpt`), `routineModel`, `featuredModel`, `persona { name, style }`, `monthlyBudgetUsd`, `features { matchCommentary, news, discord }`. **API anahtarları yanıtta asla olmaz ve panelden girilmez** (ortam değişkeni); yalnızca tanımlı mı. İşlem kaydı: `commentator.update`, `before`/`after` yalnızca değişen üst düzey alanlar, `after` ayrıca `reason`. **Halit kararları (öneri):** aylık bütçe dolunca yeni üretim durur (oyun etkilenmez; kısa anlatım ve sistem haberleri sürer), ay başında sıfırlanır; anahtarı olmayan sağlayıcıyla spiker açılamaz; harcama USD. Mock: `apps/web/src/mocks/commentator.ts` (kullanım rakamları SAHTE).
- (Faz 7) @B: Basın toplantısı sözleşmesi eklendi (`packages/shared/src/press.ts` + `contract.ts`): `getPressConference` (GET `/clubs/:clubId/press-conference` → sıradaki maç için `{ fixtureId, opponentClubId, deadline, open, questions[3]{ id, text, options[sakin, sert, trol], answer{ tone, delta }|null }, total, morale −1|0|1, rules }` ya da `null`) ve `answerPressQuestion` (POST `…/press-conference/answers`, gövde `{ fixtureId, questionId, tone }`). Yalnızca kulübün sahibi (aksi 403). Hatalar: 409 `already_answered`, `press_closed` (taktik kilidi geçti), `stale_fixture`; 404 `not_found`. Kural GAME_DESIGN › Maç motoru'nda (Halit kararı): sakin 0, sert %70 +1 / %30 −1, trol %50 ±1; toplam ≥ +2 moral yüksek, ≤ −2 düşük; o maçta tüm özelliklere ±0,25, sonraki maça taşınmaz. Önerilen `settings`: `press.harshSuccessChance` 0.7, `press.trollSuccessChance` 0.5, `press.moraleThreshold` 2, `press.moraleEffect` 0.25. Sonuç (+1/−1) cevap anında sunucuda seed'le belirlenir. Motora takım geneli bir moral girdisi gerekir (günün formu gibi). Cevaplar haber akışına `interview` olarak düşer (puan ve moral yazılmaz). Halit kararı (öneri): sorular şimdilik kalıplardan seçilir (ileride spiker yazabilir); moral rakibe gösterilmez.
- (Faz 7) @B: Derbi sözleşmesi eklendi (`packages/shared/src/derby.ts` + `contract.ts`): `listRivalries` (GET `/rivalries`, girişli herkes → `{ rules: { threshold, attendanceBonus, cardMultiplier }, rivalries[]: { clubIds (id'ye göre sıralı ikili), tension, derby, recent[≤10]: { fixtureId|null, reason, points, count } } }`, gerginliği 0'dan büyük eşleşmeler, azalan). `reason`: `redCard`, `yellowCard`, `closeResult`, `lateGoal`, `thrashing`, `pressRemark`, `carryOver` (geçen sezondan devreden yarı). Kural GAME_DESIGN › Derbiler'de (Halit kararı). Önerilen `settings`: `derby.threshold` 10, `derby.points.*` (kırmızı 3, sarı 1, kıl payı 2, son dakika golü 2, farklı skor 3, basında laf 1), `derby.seasonCarryOver` 0.5, `derby.attendanceBonus` 0.15, `derby.cardMultiplier` 1.25. Son dakika: maç saatinin 80. dakikası ve sonrası. Motora derbi maçında kart çarpanı girdisi, bilet gelirine doluluk payı, spikere derbi bilgisi gerekir. Halit kararı (öneri): rozet eşleşmenin **şu anki** derbi durumunu gösterir (oynanmış maçlarda da); kulüp sayfasında en gergin 5 rakip.
- (Faz 7) @B: Lig kupası sözleşmesi eklendi (`packages/shared/src/cup.ts` + `contract.ts`): `getCup` (GET `/cup?season=` → `{ season, rounds[4]: { round: firstRound|quarterFinal|semiFinal|final, afterLeagueRound, scheduledAt, drawn, ties[]: { id, fixtureId, homeClubId, awayClubId, neutral, scheduledAt, status, score (uzatma sonrası), decidedBy: regular|extraTime|penalties|null, penalties, winnerClubId, underdogClubId }, luckyLoserClubIds }, championClubId, rules: { underdogGap, underdogBonus, luckyLosers, extraTimeMinutes, prizes{ roundWin, runnerUp, winner } } }`). **`FixtureSchema`'ya isteğe bağlı `competition: "league" | "cup"` eklendi** (geriye uyumlu; yoksa lig). Kupa maçları `listFixtures` ve `computeStandings`'e girmemeli; `getMatch`, `getMatchReplay`, `getMatchCommentary` kupa maçı id'siyle de çalışmalı. Kural GAME_DESIGN › Lig yapısı'nda (Halit kararı). Önerilen `settings`: `cup.underdogGap` 4, `cup.underdogBonus` 0.5, `cup.extraTimeMinutes` 30, `cup.prize.roundWin` 500000, `cup.prize.runnerUp` 1000000, `cup.prize.winner` 2000000. Motorda uzatma (2×15) ve penaltı atışları, kupa ateşi girdisi ve tarafsız saha (ev sahibi avantajı yok) gerekir; konum örnekleri uzatmada da sürmeli. **Takım sayısından bağımsız (Halit kararı):** tablo şekli shared `cupBracket(n)` (bay, 1. tur maç sayısı, şanslı kaybeden sayısı, tur listesi; `roundOf32`/`roundOf16` eklendi) ve takvim `cupSchedule(ligHaftası, turSayısı)` ile hesaplanır; sunucu da bunları kullanmalı. `rounds` artık 1–6 eleman; 1. turda `byeClubIds` (tekse ligde en altta olan). `rules.luckyLosers` kaldırıldı (hesaplanıyor; henüz sunucu kodu yoktu). Halit kararı (öneri): kupa ekranı Fikstür sayfasında üçüncü sekme (`?view=cup`); ana sayfada kulübün kupa kartı.
- (Faz 2) @B: İşlem kaydı ucu eklendi: `GET /audit-log` (`getAuditLog`, `access: "user"`: yalnızca lig üyeleri, Halit kararı). Sorgu `cursor` (bu id'den eskiler) ve `limit` (varsayılan 50, en çok 100); yanıt `{ entries, nextCursor }`, en yeniden eskiye. Aktör yalnızca `{ userId, displayName }`: e-posta (`actor_email`) dönmez. `before`/`after` içinde `AUDIT_FORBIDDEN_KEYS` (PO, GK, yaşlanma profili, email, token, password, hash) bulunursa yanıt şeması reddeder; davet üretiminde kayda kod ve e-posta değil yalnızca tür yazılmalı, gizli değer görüntülemede (`secret.view`) değerin kendisi yazılmamalı. Web'in Türkçe adlarını bildiği işlemler: `seed`, `season.start`, `fixture.generate`, `fixture.postpone`, `fixture.cancel`, `match.replay`, `matchday.run`, `settings.update`, `invite.create`, `secret.view` (bilinmeyen ad olduğu gibi görünür; yeni işlem eklersen haber ver).
- (Faz 2) @B: Canlı izleme sözleşmesi `packages/shared/src/live.ts` (Halit kararları: lig üyeleri seyirci olarak izler ama hız seçemez; 2x isteği 30 sn sonra düşer → `settings` › `live.speedRequestTtlSeconds`, varsayılan 30, TODO(design)). Taşıma: SSE `GET /api/matches/:fixtureId/live` (`text/event-stream`, her `data:` satırı bir `LiveMessage`: `state` | `events` | `frames`) + `liveSpeed` POST (`request` / `accept` / `decline` / `reset`; seyirciye 403, kural ihlali 409 `speed_conflict`, canlı değilse 409 `match_not_live`). Ortak saat: `liveMatchTime(clock, realMs, goals)`: sunucu ve web aynı fonksiyonu kullanır; gol duraklaması (`GOAL_PAUSE_MS`) formülde. Olaylar ve konumlar saatin en çok `LIVE_LOOKAHEAD_MATCH_SECONDS` (30 maç sn) ilerisine kadar gönderilir; sonuç önceden sızmaz.
- (Faz 2) @B: `FIXTURE_STATUSES`'a `live` eklendi (geriye uyumlu ama DB enum'u/migration gerekebilir). Maç günü işi simülasyondan sonra fikstürü `live` yapar, yayın bitince `played`. `live` iken `getMatch` olay, istatistik, skor ve seed döndürmemeli; `getMatchReplay` 409 `match_live`. Web mock'u: `apps/web/src/mocks/live.ts` (rakip menajer bot: 2x isteğini 3 sn sonra kabul eder).
- (Faz 2) Kondisyon örnekleri (`MatchReplay.condition`) canlı akışta yok; canlı ekranda kondisyon gerekirse `frames` mesajına isteğe bağlı alan eklenir.
- (Faz 2) @B: Canlı ekran `live` durumundaki maçta `getMatch`'ten **kadroları** (`lineups`) bekliyor (sahadaki numaralar ve anlatımdaki isimler için; sonuç sızdırmaz). Olay, istatistik, skor ve seed yine boş kalmalı. Maç bitince ekran `match`, `fixtures`, `standings` sorgularını yeniler; o anda fikstür `played` olmalı.
- (Faz 2) @B: Admin lig uçları eklendi (`packages/shared/src/admin.ts` + `contract.ts`): `adminStartSeason` (POST `/admin/seasons`, `{ startsOn: "YYYY-MM-DD" }` → `{ season, fixtureCount }`, sezon sürerken 409 `season_in_progress`), `adminPostponeFixture` (POST `/admin/fixtures/:id/postpone`, `{ scheduledAt, reason? }`, oynanmış/canlı maçta 409 `fixture_not_postponable`), `adminReplayFixture` (POST `/admin/fixtures/:id/replay`, `{ scheduledAt, reason }` gerekçe 5–200 zorunlu, oynanmamışta 409 `fixture_not_played`). Yeniden oynatma kuralı (Halit kararı): sonuç silinir, **yeni seed** üretilir, yeni seed hash'i hemen yayımlanır, maç `scheduledAt`te yeniden oynanır. İşlem kaydı adları: `season.start`, `fixture.postpone` (after'da `reason`), `match.replay` (before: `score`, `seedHash`; after: `seedHash`, `scheduledAt`, `reason`). `SettingSchema`'ya isteğe bağlı `description` eklendi (`settings/defaults.ts`'teki açıklama gönderilebilir). Ayar güncellemede yanlış türe 400 `invalid_value` bekleniyor. Web mock'u: `apps/web/src/mocks/handlers.ts`.
- (Faz 2) Admin girişindeki TOTP ekranı yok: [B] TOTP görevi sözleşmeyi (ör. giriş yanıtında `totpRequired`, ayrı doğrulama ucu) eklediğinde web tarafı yapılır. Maç iptali (GAME_DESIGN'da var) ROADMAP'te görev değil; gerekirse eklenir.
- (Faz 2) @B: Süper admin oyuncu düzeltmesi sözleşmesi eklendi (`packages/shared/src/admin.ts`: `AdminUpdatePlayerBodySchema`; `contract.adminUpdatePlayer`, PUT `/admin/players/:playerId`, `{ changes, reason }` → `PlayerPublic`). Yalnızca açık alanlar (ad, soyad, yaş, mevki, forma no, kulüp, karakter, özellikler) değişir; **gizli değerler bu uçla değişmez** çünkü işlem kaydı herkese açık. Sunucu MY'yi (`computeCurrentAbility`) ve potansiyel aralığını yeniden hesaplar. Hatalar: 404 `not_found`, 400 `no_changes`, 409 `shirt_number_taken`. Kayıt: `player.update`, `before`/`after` yalnızca değişen alanlar düz anahtarlarla (`passing: 14`), kulüp `club` anahtarıyla kulüp adı ya da "Serbest", MY değiştiyse `currentAbility`; `after` ayrıca `player` (ad soyad) ve `reason`. Kulüp değişince eski kulübün kayıtlı taktiğinden oyuncu çıkarılmalı. Mock: `apps/web/src/mocks/admin-corrections.ts`.
- (Faz 2) @B: Süper admin kulüp düzeltmesi sözleşmesi eklendi (`AdminUpdateClubBodySchema`; `contract.adminUpdateClub`, PUT `/admin/clubs/:clubId`, `{ changes, reason }` → `Club`). Değişebilen alanlar: `name`, `shortName`, `primaryColor`, `secondaryColor`, `stadiumName`; sahiplik ve bot durumu değişmez. Hatalar: 404 `not_found`, 400 `no_changes`, 409 `club_name_taken` (ad ya da kısaltma başka kulüpte, büyük/küçük harf duyarsız). Kayıt: `club.update`, `before`/`after` yalnızca değişen alanlar, `after` ayrıca `reason`.
- (Faz 2) @B: Oyuncu durumu sözleşmesi eklendi (`packages/shared/src/condition.ts` + `contract.ts`): `getSquadCondition` (GET `/clubs/:clubId/condition` → `{ clubId, fixtureId, players: [{ playerId, form: −2…+2, condition: 0–100 }] }`) ve `getNextOpponent` (GET `/clubs/:clubId/next-opponent` → `{ fixture, opponentClubId, lineup: { formation, starters: LineupEntry[11] } | null }` ya da maç kalmadıysa `null`); ikisi de yalnızca sahibine, aksi 403. Form seviyesi motorun `EnginePlayer.form` girdisiyle aynı; sunucu maç gününde aynı değeri motora vermeli. **Halit kararı (öneri):** rakibin şu an kayıtlı dizilimi gösterilir, kilitle kesinleşir; rakibin kayıtlı taktiği yoksa `lineup: null`. Roller ve talimatlar yanıtta olmamalı. Mock: `apps/web/src/mocks/condition.ts` (kondisyon SAHTE).
- (Faz 2) @B: Web senaryo oyuncu değişikliklerini ve yedekleri gösteriyor: taktik ekranı > Talimatlar'da her senaryoda (geride / önde) en fazla 5 değişiklik (çıkan, giren, en erken dakika; varsayılan 60); kadro değişince geçersiz kalan değişiklik kaydedilmez (kaydetmeden önce atılır). Maç ekranında değişiklikten sonra giren oyuncu çıkanın yuvasında gösterilir (saha, top kimde, kondisyon), anlatımda `substitution` / `tacticChange`, raporda "Oyuncu değişiklikleri" ve puan listesinde oyuna giren yedekler. Mock maçlar `substitutions: true` ile oynuyor. **Motor varsayılanı (`DEFAULT_ENGINE_CONFIG.substitutions`) artık açılabilir.** Mock maçlar kullanıcının kayıtlı taktiğini değil otomatik dizilimi kullandığı için senaryo listesi mock tekrarında görünmez (sakatlık ve yorgunluk değişiklikleri görünür).
- (Faz 2) @B: Bot takım sözleşmesi eklendi: `contract.adminCreateBotClub`, POST `/admin/clubs`, gövde `AdminCreateBotClubBodySchema` (ad, kısaltma, renkler, stadyum, `strength`: `BOT_STRENGTHS` 5 seviye) → `CreatedBotClubSchema` (`club`, `strength`, `startingElevenAbility`, `playerCount`, `joinsSeason`). `ClubSchema`'ya isteğe bağlı `joinsSeason` eklendi (geriye uyumlu): yalnızca lige henüz katılmamış botta dolu; bu kulüpler puan tablosu, fikstür, kupa ve finans listesine girmez, yeni sezon başlarken katılır (sonra alan kalkar). Yeni ayarlar: `league.maxClubs` 25, `bot.strength.veryWeak|weak|average|strong|veryStrong` 45/52/58/64/70 (hedef ilk 11 ortalama MY). Hatalar: 409 `club_name_taken`, 409 `league_full`. Kayıt: `club.create`, `after` = `name`, `shortName`, `strength`, `startingElevenAbility`, `joinsSeason`. Mock kadroyu `generateSquad`'ın `potentialMean`'ini ikili aramayla ayarlayıp `startingElevenStrength` hedefe yaklaşınca seçiyor (`apps/web/src/mocks/bots.ts`); sunucu aynı yolu ya da daha iyisini kullanabilir. Gizli değerler (PO, GK, yaşlanma) normal üreticiyle sunucuda kalır.
- (Faz 3) @B: Antrenman odağı sözleşmesi eklendi (`packages/shared/src/training.ts` + `contract.ts`: `getTraining` GET, `saveTraining` PUT `/clubs/:clubId/training`, `{ focus }` → `ClubTraining { clubId, focus, updatedAt }`). Halit kararı: kulüp **tüm kadro için tek** haftalık odak seçer; seçenekler `balanced` (Dengeli), `technical`, `mental`, `physical`, `goalkeeping` (oyuncu kartındaki özellik gruplarıyla aynı, `TRAINING_FOCUS_ATTRIBUTES`). Hiç seçilmediyse `balanced` + `updatedAt: null`. Taktik gibi yalnızca kulübün sahibi görür/değiştirir (aksi 403); kilit yok, değişiklik bir sonraki haftalık gelişim hesabında geçerli. Çarpanlar (Halit kararı, 2026-12-01): seçilen grup **×1,20**, diğer üç grup **×0,93**, Dengeli'de hepsi ×1,00; toplam gelişim yaklaşık aynı kalır (odak bonus değil, yön seçimi). `settings` anahtarları: `training.focusMultiplier` = 1.2, `training.otherMultiplier` = 0.93 (admin panelinden değiştirilebilir). Web: `/training` sayfası, Kulübüm'den bağlantı.
- (Faz 3) @B: Oyuncu profili sözleşmesi eklendi (`packages/shared/src/player.ts`: `AbilityHistoryPointSchema`, `PlayerProfileSchema`; `contract.getPlayer`, GET `/players/:playerId`, lig üyelerine açık, 404 `not_found`). Yanıt `{ player: PlayerPublic, history: [{ season, age, currentAbility }] }`: sezon başına bir nokta, eskiden yeniye, son nokta güncel MY. Sezon sonu MY'nin saklanması gerekir (sezon sonu işleriyle birlikte). Web: `/players/:playerId`, oyuncu kartında "Profili aç".
- (Faz 3) Oyuncu profiline ileride kondisyon, moral ve günün formu (Hamıbıra'nın motor 0.2.0 PR'ı) eklenebilir; bunlar `PlayerPublic`'e ya da profile açık alan olarak eklenince [F] tarafı yapılır.
- (Faz 4) Açık artırma kararları (Halit, 2026-12-01): para birimi **€**, tutarlar tam sayı euro; oyuncunun **sezonluk maaşı ve 1–3 sezonluk sözleşmesi sunucuda MY ve yaşa göre otomatik** belirlenir (pazarlık yok); en yüksek teklifin **tutarı herkese görünür, kimin verdiği bitene kadar gizli**, kulüp yalnızca kendisinin önde olup olmadığını görür. GAME_DESIGN'daki açık soru ("en yüksek teklifi kimin verdiği gizli mi") bununla cevaplandı.
- (Faz 4) @B: Açık artırma sözleşmesi eklendi (`packages/shared/src/auction.ts` + `contract.ts`): `getAuction` (GET `/auction` → `{ auction, lots, finance, serverTime }`), `placeBid` (POST `/auction/lots/:lotId/bids`, `{ amount }` → `{ lot, finance }`). `Lot.leading` isteyen kulübe göre hesaplanır; `winnerClubId` yalnızca satıldıktan sonra dolar; teklif verenin kimliği hiçbir yanıtta yok. Hatalar (409): `bid_too_low` (`details.minNextBid`), `already_leading`, `own_player`, `insufficient_funds`, `squad_full`, `wage_cap_exceeded`, `auction_closed`; kulüpsüz kullanıcı 403. En düşük teklif: shared `minNextBid` (taban ya da en yüksek × 1,05 yukarı yuvarlı; oran `settings`'e taşınabilir). Taban fiyat, maaş ve sözleşme formülleri GAME_DESIGN'da yok: `settings` varsayılanı + `TODO(design)`. Web ilk sürümde 5 sn'de bir yeniler; canlı akış (SSE) gerekirse sonra. Mock: `apps/web/src/mocks/auction.ts`.
- (Faz 4) Finans görünürlüğü (Halit kararı, 2026-12-01): her kulübün **bütçesi ve maaş toplamı / tavanı herkese açık**; gelir-gider dökümü, bütçe hareketleri ve oyuncu maaşları **yalnızca kulübün sahibine**. Bloke tutarı herkese açık özette yok (açık artırmada kimin önde olduğunu sızdırır).
- (Faz 4) @B: Finans sözleşmesi eklendi (`packages/shared/src/finance.ts` + `contract.ts`): `listFinances` (GET `/finances` → `ClubFinanceSummary[]` `{ clubId, budget, wageTotal, wageCap }`, lig üyelerine açık) ve `getClubFinance` (GET `/clubs/:clubId/finance` → `ClubFinanceDetail { summary, season, blocked, available, income[], expenses[], wages[], transactions[] }`, yalnızca sahibi, aksi 403). `transactions[].amount` işaretli tam sayı (gelir +, gider −), en yeniden eskiye; türler `FINANCE_KIND_LABELS`'ta (`opening` dahil). `income`/`expenses` sezon toplamları pozitif. Bütçe = hareketlerin toplamı olmalı. Maaş tavanı ve gelir formülleri (ortak gelir payı, bilet, performans primi) `settings`'ten okunmalı; GAME_DESIGN'da sayı olmayanlar `TODO(design)`. Teklif sonrası web `["finance"]` sorgularını yeniler. Mock: `apps/web/src/mocks/economy.ts`.
- (Faz 5) Teknik direktör kararları (Halit, 2026-12-01): her kulübün hocasının **adı, yaşı ve özellikleri herkese açık**, maaş ve sözleşme yalnızca sahibine. Hocası olan kulüp de havuzdaki bir hocaya teklif verebilir; **kazanırsa eski hoca otomatik kovulur** ve tazminatı (kalan maaşın yarısı) ödenir; bu tutar teklif verirken kullanılabilir paradan ayrılmış sayılır. **Hocasız kulüpte** gelişim çarpanı nötr (T = 1,00), potansiyel aralığı en geniş (±12). `settings`: `coach.noCoachMultiplier` = 1.0 (TODO(design)).
- (Faz 5) @B: Teknik direktör sözleşmesi eklendi (`packages/shared/src/coach.ts` + `contract.ts`): `listCoaches` (GET `/coaches` → `CoachPublic[]`, maaşsız), `getClubCoach` (GET `/clubs/:clubId/coach` → `ClubCoach { clubId, coach, contract: { salary, untilSeason, seasonsLeft, fireCost } }`, yalnızca sahibi, aksi 403), `fireCoach` (DELETE `/clubs/:clubId/coach`, 409 `no_coach` / `insufficient_funds`; tazminat `releaseCompensation` hareketi olarak yazılır, işlem kaydına da girmeli), `getCoachAuction` (GET `/auction/coaches` → `{ auction, lots: CoachLot[], finance, replaceCost, serverTime }`), `placeCoachBid` (POST `/auction/coaches/:lotId/bids`, hatalar `BID_ERROR_CODES`). Özellik anahtarları `COACH_ATTRIBUTES` (1–20); güçlü/zayıf yön `coachProfile` ile özelliklerden türetilir (en yüksek iki, en düşük bir), üretici 2 güçlü 1 zayıf yönü belirgin yapmalı. **Bloke ortak:** `AuctionFinance.blocked` ve finans ayrıntısındaki bloke, oyuncu ve hoca tekliflerinin toplamı. Hoca tekliflerinde kadro ve oyuncu maaş tavanı kontrolü yok; hoca maaşının tavana sayılıp sayılmayacağı TODO(design). Hoca maaş ve taban fiyat formülü GAME_DESIGN'da yok: `settings` + TODO(design). Mock: `apps/web/src/mocks/coach.ts`.
- (Faz 5) PAF kararları (Halit, 2026-12-01): "haftada bir değişiklik" **oyuncu başına** (taşınan oyuncu o hafta yeniden taşınamaz). Sezon sonunda 21'i geçecek gence karar (A takım / havuz / serbest) önceden seçilebilir; **seçilmezse A takımda yer varsa oraya, yoksa havuza**. PAF kadroları ve PAF ligi **herkese açık**; maç kadrosu ve kararlar yalnızca sahibine. Maç kadrosu 11 + en fazla 7; **seçilmezse sunucu en iyileri seçer**.
- (Faz 5) @B: PAF sözleşmesi eklendi (`packages/shared/src/youth.ts` + `contract.ts`): `getYouthSquad` (GET `/clubs/:clubId/youth` → `YouthSquad { clubId, season, players: [{ player, isNew, agesOut, movedThisWeek }], lineup, decisions }`; başkasına `lineup` ve `decisions` null), `saveYouthLineup` (PUT `.../youth/lineup`, `{ lineup: { starters: 11, bench: ≤7 } | null }`, 400 `invalid_lineup`), `moveSquadPlayer` (POST `/clubs/:clubId/players/:playerId/move`, `{ to: "first" | "youth" }`, 409 `youth_full` / `first_squad_full` (25) / `too_old` / `moved_this_week` / `already_there`), `saveAgeOutDecision` (PUT `.../youth/decisions/:playerId`, `{ decision | null }`, 409 `not_aging_out`), `getYouthLeague` (GET `/youth-league` → `{ season, rows: StandingRow[], lastRound: { round, results: [{ homeClubId, awayClubId, score, scorers: [{ playerId, name, clubId, minute }] }] } | null }`). Hafta sınırı: pazartesi 00:00 (İstanbul önerilir). İlk 11'deki oyuncu taşınırsa web mock'u yerine ilk yedeği koyuyor, yedek yoksa kadro otomatiğe dönüyor; sunucu da öyle yapmalı. Taşınan oyuncunun forma numarası boşalır. A takım `getClub` yalnızca `squad = "first"` döndürmeye devam etmeli. Mock: `apps/web/src/mocks/youth.ts`.
- (Faz 5) PAF oyuncusunu A takımın maç kadrosuna yedek yazma (GAME_DESIGN: o hafta PAF maçında oynayamaz) taktik ekranında yapılacak; `TacticSchema.bench` PAF oyuncu id'lerini kabul etmeli. Ayrı görev olarak eklenebilir.
- (Faz 5) PAF antrenman odağı (Halit kararı, 2026-12-01): PAF'ın A takımdan **ayrı** haftalık antrenman odağı vardır; seçenekler ve çarpanlar A takımla aynı (`training.focusMultiplier`, `training.otherMultiplier`). @B: `getYouthTraining` / `saveYouthTraining` (GET/PUT `/clubs/:clubId/youth/training`, `ClubTraining` döner, yalnızca sahibi, aksi 403); haftalık gelişimde `squad = "paf"` oyunculara bu odak, A takıma mevcut odak uygulanır. Oyuncu A takıma alınınca A takım odağına geçer. Web: Antrenman sayfasında "A takım / PAF" seçici (`/training?squad=youth`), PAF sayfasından bağlantı.
- (Faz 5) @B: Tesis sözleşmesi eklendi (`packages/shared/src/facility.ts` + `contract.ts`): `getClubFacilities` (GET `/clubs/:clubId/facilities` → `{ clubId, stadium, academy, available, constructionDays }`; her tesis `{ kind, level, construction: { toLevel, startedAt, completesAt } | null, levels: [5 × { level, upgradeCost, upkeepPerSeason, capacity | null, youth: { perSeason, averagePotential, wonderkidPercent } | null }] }`) ve `upgradeFacility` (POST `/clubs/:clubId/facilities/:kind/upgrade`, yalnızca sahibi, 409 `max_level` / `under_construction` / `insufficient_funds`). Bedel `investment` hareketi olarak peşin yazılır ve kullanılabilir bütçeye (bütçe − açık artırma blokesi) göre denetlenir. Seviye tablosu `settings`'ten gelmeli; altyapı satırları GAME_DESIGN tablosundan; stadyum kapasitesi, bedeller ve bakım GAME_DESIGN'da yok: `settings` + TODO(design). **Halit kararları (öneri):** seviyeler ve inşaatlar herkese açık, `available` yalnızca sahibine; başlayan inşaat iptal edilmez; stadyum ve altyapı aynı anda ayrı ayrı inşa edilebilir, bir tesiste tek seviye; inşaat sürerken eski seviye ve eski bakım geçerli. Mock: `apps/web/src/mocks/facilities.ts` (stadyum sayıları SAHTE).
- (Faz 7) @B: Haftanın golü sözleşmesi `packages/shared/src/goal-of-week.ts`: `getGoalOfWeek` GET `/goal-of-week` (`access: user`) → `{ current, winners }`; `voteGoalOfWeek` POST `/goal-of-week/votes` `{ season, week, candidateId }` → `GoalOfWeek`. Hafta = İstanbul Pazartesi–Pazar; `week` sezonun maç olan haftalarının sırası (1'den). `current` = bütün maçları oynanmış en son hafta. Adaylar: lig + kupa gollerinden `difficulty` en yüksek `goalOfWeek.candidates` (varsayılan 5); `difficulty` olmayan (kendi kalesine) ve penaltı golleri hariç; eşit zorlukta önce oynanan maç/gol önce. Aday id'si mock'ta `<fixtureId>-<seq>`. Kapanış: sonraki haftanın ilk maçı `scheduled` dışına çıkınca (`closesAt` = o maçın saati). Açıkken `votes` ve `totalVotes` null olmalı (yanıtta oy sızmasın), `myVoteId` dolu. Kapanınca kazanan: en çok oy, eşitlikte liste sırası (zorluk, sonra zaman). Hatalar: 409 `voting_closed`, 409 `own_club_goal`, 404 `not_candidate`. Kazanan için bir haber (spiker) üretilmesi öneriliyor. Mock: `apps/web/src/mocks/goal-of-week.ts` (diğer üyelerin oyları SAHTE).
- (Faz 7) @B: Sezon sonu ödülleri sözleşmesi `packages/shared/src/awards.ts`: `getSeasonAwards` GET `/awards?season=` → `SeasonAwards` (`status`: `notStarted` | `voting` | `revealed`), `voteAward` POST `/awards/votes` `{ season, kind, candidateId }` → `SeasonAwards`. Hatalar: 409 `voting_closed`, 409 `own_club_player`, 404 `not_candidate`. Açıklanana kadar `votes`/`totalVotes`/`winnerId` null olmalı. Ayarlar: `awards.votingDays` 3, `awards.candidates` 5, `awards.minMatchShare` 0.5, `awards.youngMaxAge` 21, `awards.potentialChance` 0.25, `awards.potentialBoost` 3, `awards.growthChance` 0.25, `awards.growthBoost` 0.1. Açıklanınca Kürdon'dor/Puskás/genç kazananına PO ve GK artışı bağımsız zarlarla, **seed'li ve kayda geçerek** uygulanmalı; sonuç istemciye dönmemeli (`potentialRange` kendiliğinden kayabilir). TODO(design): Yılın Çöpü formülü GAME_DESIGN'da yalnızca "pahalı ama kötü"; mock'ta puan = bedel × (7 − ortalama), 3 maçtan az oynayanın ortalaması 5,5 sayılıyor (`apps/web/src/mocks/awards.ts`; mock'ta açık artırma geçmişi olmadığı için bedeller SAHTE). Son haftanın haftanın golü oylaması sonraki hafta olmadığı için kapanmıyor: öneri, ödül oylaması açılırken kapansın ki kazananı Puskás adayı olabilsin (karar gerekirse Halit'e sorulmalı).
- (Faz 7) @B: Sesli odalar sözleşmesi `packages/shared/src/voice.ts`: `listVoiceRooms` GET `/voice/rooms` → `VoiceRoom[]` (lig odası `league` her zaman ilk sırada; maç odaları `match-<fixtureId>`, açık olanlar ve 24 saat içinde açılacaklar), `joinVoiceRoom` POST `/voice/rooms/:roomId/token` → `VoiceToken { roomId, url, token, identity, canSpeak, expiresAt }`, `adminKickVoiceParticipant` POST `/admin/voice/rooms/:roomId/kick` `{ userId, reason }` → `{ ok: true }`. Hatalar: 409 `room_closed`, 403 `voice_kicked`, 404 `not_found`. Token LiveKit `AccessToken` ile sunucuda üretilmeli: `identity` = kullanıcı id'si, `name` = görünen ad, `roomJoin` + `room` = oda id'si, `canSubscribe: true`, `canPublish` yalnızca konuşabilenler için (maç odasında iki menajer), `canPublishData: false`, kısa ömür. LiveKit adresi, API anahtarı ve gizli anahtar yalnızca sunucu ortam değişkenlerinde olmalı (repoya yazılmaz); yanıtta yalnızca `url` ve token döner. Maç odası maç bitişinden `voice.matchRoomCloseMinutes` sonra `RoomService.deleteRoom` ile kapatılmalı (istemci `ROOM_DELETED` nedenini "Oda kapandı" diye gösteriyor). Çıkarma `RoomService.removeParticipant` ile yapılmalı (istemci `PARTICIPANT_REMOVED` nedenini gösteriyor), işlem kaydına `voice.kick` (`after`: `userId`, `name`, `reason`, `minutes`) yazılmalı ve kişi `voice.kickMinutes` dk o odaya token alamamalı. Kayıt (Egress) açılmamalı. Ayarlar: `voice.matchRoomOpenMinutes` 15, `voice.matchRoomCloseMinutes` 15, `voice.kickMinutes` 60 (TODO(design): çıkarma süresi GAME_DESIGN'da yok, 60 dk varsayılan).
- (Faz 8) @B: Kulüp müzesi sözleşmesi `packages/shared/src/museum.ts`: `getClubMuseum` GET `/clubs/:clubId/museum` (lig üyelerine açık, 404 `not_found`) → `{ clubId, trophies[], legends[], records, rules: { legendCount } }`. `trophies`: `kind` `league` | `cup` | `award` (`award` = ödül türü, `flop` dahil) | `goalOfWeek` (`week`, `goal`), yeniden eskiye. `legends`: kulüpte en çok maç ve en çok gol atan `museum.legendCount` (5) oyuncu + Kürdon'dor/Puskás/genç kazananlar; `matches`, `goals`, `seasons`, `awards`, `atClub` (satılan/emekli oyuncu kalır, adı ve mevkii saklanmalı). Kendi kalesine gol sayılmaz. `records`: `biggestWin` (fark, eşitse çok gol), `mostGoalsInSeason`, `mostExpensiveTransfer` (açık artırma bedeli). Bütün sezonları kapsamalı; gizli değer yok. TODO(design): `museum.legendCount` 5 benim varsayılanım. Mock: `apps/web/src/mocks/museum.ts` (tek sezon; transfer bedelleri SAHTE).
