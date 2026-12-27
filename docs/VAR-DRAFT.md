# KAGZ · Video incelemesi taslağı

**Durum** Tasarım önerisi. Oyunda etkinleştirilmedi. İlk prototip yalnızca bitmiş maçın yeniden izlenmesinde çalışır. Gerçek bir hakem incelemesi yapılmış izlenimi vermemek için başlık “Pozisyon analizi” olur. Maç sonucunu, cezayı ve zamanı değiştirmez.

## İlk sürümde hangi görüntü açılır?

| Olay           | Gösterilecek an                                                           | Güvenlik sınırı                                                                                                          |
| -------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Penaltı kararı | Son faulden önceki iki saniye ve temas anı, normal hız ile yarım hız      | Penaltı vuruşunun sonucunu karar anında gösterme. Seri penaltıları dışarıda tut.                                         |
| Kırmızı kart   | İlgili oyuncunun faulü veya kavgadaki hareketi, ardından hakem kararı     | Mevcut redCard doğrudan kırmızı ile ikinci sarıyı birlikte kodluyor. Tür doğrulanmıyorsa yalnızca kart tekrarını göster. |
| Gol            | Son hücumdaki kilit pas ve gol. Sınıra yakın koşu varsa pas anını dondur. | Takip koordinatları gövde merkezine ait. Ayak, baş ve omuz için ölçüm olmadan santimetreyle ofsayt hükmü verme.          |
| Hatalı kimlik  | Faulü yapanla kart alanı karşılaştır                                      | Kimlikler ve olay bağı doğrulanmadan oyuncu düzeltmesi önerme.                                                           |

Gollerin tümü kontrol adayı olur. Görünür tekrar yalnızca bir neden varsa açılır. Örneğin son pas anında ofsayt hattına yarım metreden yakın koşucu, kale çizgisi belirsizliği veya hücumdaki temas. Yarım metre yalnızca klip seçme eşiğidir. Rastgele gol iptali veya hakem hatası eklenmez.

## Görüntü akışı

1. İzleyici maç raporunda “Pozisyonu izle” düğmesini seçer. Tekil anahtar maç kimliği ve olay sıra numarasıdır. Aynı olayı tekrar almak ikinci bildirim üretmez.
2. Yayın kamerası önce normal hızda yaklaşmayı gösterir. Ardından ağır çekimde temas veya pas anı gösterilir. Yoruma açık şiddet için normal hız korunur.
3. Karar kayıtta açıklandıysa karar kartı gösterilir. “Tekrarı geç” her zaman kullanılabilir. Eksik karelerde 2D özet açılır. Tekrar bittiğinde önceki izleme konumuna dönülür.

## Gerçek karar değişikliği için ayrı onay gerekir

Sunucu önce geçici karar, gerekçe ve kanıt zamanını kaydetmeli. Son kararı hakem verir. Bir karar kesinleşmeden takip eden olaylar izleyiciye gönderilmemeli. Mevcut istemcideki yayın saati durdurulmamalı. Gol, kart, eksilen oyuncu, istatistik, bahis, puan ve ceza işlemleri yalnızca kesin olaydan tek sefer üretilmeli. Önceki maçların olayları yeniden yazılmamalı. Bu, yeni olay sözleşmesi ve sürümlenmiş simülasyon gerektirir.

2026/27 kural profili için açıkça hatalı ikinci sarı ve tercihli korner incelemesini ayrı seçenekler olarak tanımla. Kaynak olay bu ayrımı taşımıyorsa seçenek kapalı kalsın.

## Kabul testleri

- Aynı kayıt inceleme açık ve kapalı oynatıldığında skor, xG, kartlar, zaman ve doğrulama özeti aynı kalır.
- Sıradaki gol ve penaltı sonucu erken açıklanmaz. Tekrar sırasında bağlantı kesilirse son açıklanan olaydan devam edilir.
- Kendi kalesine gol ile onu izleyen gol bildirimi tek klip üretir. Kaleci hatası da aynı kurala tabidir.
- İkinci sarı, doğrudan kırmızı, kimliği eksik kart, penaltı serisi ve devam eden avantaj ayrı fikstürlerde denenir.
- Eski maçta inceleme gerekçesi yoksa karar uydurulmaz. Mobilde, 2D geçişte ve süre atlamada tek karelik geleceği gösterme hatası aranır.

Kaynaklar

- [IFAB video inceleme protokolü](https://www.theifab.com/laws/latest/video-assistant-referee-var-protocol/)
- [IFAB 2026/27 değişiklikleri](https://downloads.theifab.com/downloads/changes-to-the-laws-of-the-game-202627?l=en)
