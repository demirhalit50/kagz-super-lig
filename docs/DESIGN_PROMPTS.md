# Claude Design prompt'ları

Logo ve ana sayfa taslağı için Claude Design'a verilecek prompt'lar (ROADMAP › Faz 3 › Logo ve ana sayfa). Renkler ve fontlar `apps/web/src/index.css` temasıyla aynıdır. Önce logo, seçilen logo ile ana sayfa istenir. Son seçim Halit'in.

## 1. Logo

```text
"KAGZ Süper Lig" için logo tasarla. Bu, 12–25 arkadaşın her birinin kendi kulübünü yönettiği, tarayıcıdan ve telefondan oynanan kapalı bir futbol menajerlik oyunu. Kullanıcı maçı canlı oynamıyor: taktiğini kuruyor, maç gününü bekliyor, sonra 2D maç tekrarını izliyor. Ton: arkadaş grubu sıcaklığı ama ciddi bir menajerlik oyunu. Çizgi film gibi olmasın, kurumsal soğukluk da olmasın.

Kısıtlar:
- Koyu tema öncelikli. Arka plan #0E141B, yüzey #17202A, metin #E8EEF4, ikincil metin #93A4B5. Vurgu renkleri: mavi #4C9AFF, turuncu #FF9F43, saha yeşili #1F6B3A. Logo en fazla 2–3 renk kullansın, gradient yok ya da çok az.
- Yazı tipi: başlıklarda Space Grotesk, gövdede Inter. Wordmark Space Grotesk 700 tabanlı olabilir, harflere özgün dokunuşlar ekleyebilirsin.
- Türkçe karakterler doğru yazılsın: "SÜPER LİG" yazısında Ü'nün iki noktası ve büyük İ'nin noktası görünsün.
- Resmi Süper Lig / TFF logosuna, kupasına ya da renklerine benzemesin; tamamen özgün olsun.
- 32 px favicon boyutunda da okunabilsin.

İstediğim çıktılar:
1. Önce 3 farklı yön göster, her birine kısa bir gerekçe yaz (ör. A: geometrik top / saha çizgisi, B: arma / rozet, C: "K" monogramı).
2. Seçilen yön için: yatay ana logo (amblem + "KAGZ SÜPER LİG"), dikey (stacked) sürüm, yalnızca amblem.
3. Uygulama ikonu: yuvarlatılmış kare zemin üzerinde amblem; 512×512, 192×192 ve 32×32 önizlemeleri.
4. Tek renk sürümler: koyu zemin üzerinde açık, açık zemin üzerinde koyu.
Hepsini sade çizgilerle, SVG olarak ver.
```

## 2. Ana sayfa (merkez ekran)

```text
Aynı oyunun ana sayfasını (merkez ekran) seçtiğimiz logoyla tasarla. Önce 390 px telefon, sonra 1280 px masaüstü.

Bağlam: Arayüz Türkçe. Kullanıcı bir kulübün başkanı ve menajeri. Maçlar haftada 2–3 gün, belirli saatlerde sunucuda oynanıyor; kullanıcı maçtan önce taktiğini kaydediyor (taktik maçtan 1 saat önce kilitlenir). Uygulamayı açınca ilk bakışta şu soruların cevabını görmeli: "Sıradaki maçım ne zaman, hazır mıyım, ligde neler oluyor?"

Ekranda olacaklar (önem sırasıyla):
1. Üst başlık: küçük logo, sağda çıkış ikonu.
2. Kulüp kartı: kulüp arması (renkli rozet), kulüp adı, lig sırası (ör. 4./12), puan, son 5 maçın formu (G/B/M rozetleri), bütçe (ör. €4,25 mn).
3. Sıradaki maç kartı (ekranın kahramanı): iki takımın arması ve adı, ev sahibi mavi #4C9AFF, deplasman turuncu #FF9F43; geri sayım ("2 g 14 sa 30 dk"); taktik durumu ("Taktik kaydedildi ✓" ya da sarı uyarı); büyük birincil buton "Taktiği düzenle".
4. Hızlı erişim ızgarası (telefonda 3 sütun, masaüstünde 6), ikon + etiket: Antrenman, PAF takımı, Teknik direktör, Tesisler, Finans, Haberler, Haftanın golü, Ödüller, Lig kupası, İddia, Kara market, Müze, Sesli oda, İşlem kaydı. Henüz açılmamış bir özellik soluk ve "Yakında" etiketli görünebilmeli.
5. Mini puan tablosu: ilk 5 takım + benim takımım vurgulu.
6. Son sonuçlar ve son haberler (birkaç satır, "Tümü" bağlantısıyla).
7. Duyuru kartı: basın toplantısı daveti ya da haftanın golü oylaması.

Gezinme: telefonda altta sabit sekme çubuğu (Ana sayfa, Kulübüm, Taktik, Fikstür, Transfer); masaüstünde solda 220 px yan menü.

Kurallar:
- Mobil öncelik. Tüm dokunma alanları en az 44×44 px. Hover'a bağlı bilgi yok.
- Koyu tema: arka plan #0E141B, kart #17202A, ikinci yüzey #1D2833, kenarlık #243140, metin #E8EEF4, ikincil metin #93A4B5, başarı #3DDC97, uyarı #FFD166, tehlike #FF5C5C, saha yeşili #1F6B3A. Kart köşeleri 12 px, buton köşeleri 8 px.
- Başlıklar Space Grotesk, gövde Inter. İkonlar lucide tarzı çizgi ikonlar.
- Uygulama React + Tailwind + shadcn/ui ile yazılı; tasarım bu bileşenlerle (kart, rozet, buton, sekme) kolayca kurulabilecek kadar sade olsun.
- Gerçek kulüp, oyuncu ya da lig adı kullanma; "Kadıköy Rüzgarı", "Ege Yıldızları" gibi uydurma Türkçe kulüp adları kullan.
- Telefonda ilk ekranda kulüp kartı, sıradaki maç kartı ve hızlı erişimin ilk satırı görünsün.

Çıktılar: telefon (390×844) ve masaüstü (1280×800) mockup'ları. Ayrıca sıradaki maç kartının 3 hali: "maç bugün", "maç oynanıyor" (kırmızı CANLI rozeti), "maç bitti" (skor ve "Tekrarı izle" butonu).
```
