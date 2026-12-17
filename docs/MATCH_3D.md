# 3D maç yayını

Canlı maç ve tam maç tekrarı ilk konum verisini alınca 3D açılır. Stadyum yüklenirken 2D görünüm maçı göstermeye devam eder. **2D Saha** ve **3D Saha** düğmeleri aynı maç saatinde görünümü değiştirir. Canlı maçta izleyici ortak saati değiştiremez. Tam maç tekrarında mevcut zaman çubuğu çalışır.

## İlk inceleme ve değişiklikler

| Öncelik | Gözlem                                                                          | Uygulama                                                                                                                                           |
| ------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1       | Canlı maç ve tam tekrar yalnızca tepeden 2D saha gösteriyordu.                  | İkisi de aynı saatten ve aynı konum örneklerinden 3D görüntü üretiyor.                                                                             |
| 1       | Gol klibi oluşturulurken oyuncu hareketleri ve forma numaraları sabitleniyordu. | Yeni olaylar hareket listesine işleniyor. Oyuna giren futbolcunun numarası güncelleniyor ve kırmızı kart gören oyuncu sahadan ve radardan çıkıyor. |
| 1       | 3D görüntü kesilirse canlı yayını izlemeye devam etmek gerekiyordu.             | WebGL 2 yoksa, hazırlık 20 saniyeyi aşarsa veya grafik bağlamı kaybolursa ekran 2D'ye dönüyor.                                                     |
| 2       | Yakın çekimde diğer oyuncuların konumu kayboluyordu.                            | Yayın ve yakın takipte radar var. Geniş kamera daha çok oyuncuyu kadraja alıyor. Futbolcuya dokununca mevcut oyuncu kartı açılıyor.                |
| 2       | Gol çizgisi tam yandan görülüyor ve file kapalı bir kutu gibi duruyordu.        | Yayın kamerası ceza alanına girerken çapraz açıya geçiyor. Kalenin açık ağzı ve ağ örgüsü var.                                                     |

## Veri ve sınırlar

`LiveMatchViewer` sunucunun SSE akışını alır. `MatchStage` ortak saatte açılmış olayları, devre yönünü ve ara konumları hesaplar. `MatchPitch3D` aynı veriyi çizer. Ek bağlantı açmaz. Oyun kuralları, maç sonucu ve hız izinleri değişmedi. Sahne ve modeller ilk konum geldiğinde 3D görünüm için yüklenir. Bazı model dosyaları eksikse mevcut basitleştirilmiş çizim kullanılır.

## 1. adım · Futbolcu ve kaleci hareketleri

- Canlı akışta gelen konumlar vuruşun başlangıcını ve kalecinin hamle yönünü belirler. Şut yüksekliği görsel olarak hesaplanır. Skor ve tribün tepkisi yalnızca ortak saat olaya ulaştığında değişir.
- Yürüme, koşu ve sprint aynı adım döngüsünü paylaşır. Kamera geçişlerinde adımlar sürer.
- Özel animasyon dosyaları bulunmadığında paket modelinde kısa pas, uzun vuruş, kalecinin yan adımı, topu toplama, blok ve iki yana uzanma hareketleri eklem dönüşleriyle çizilir. Kaleci topun geliş yüksekliğine göre uzanır, yere iner ve yeniden hazır duruşa geçer.
- Topun ve oyuncuların konumları maç motorundan gelir. Konum örneklerinin arasındaki temaslar yaklaşık olduğundan her pozisyonda topun ayağa veya ele tam değmesi garanti edilmez.

## 2. adım · Top kontrolü, çalım ve ikili mücadele

- Canlı 3D, tam maç tekrarı ve kısa tekrarlar aynı temas zamanlarını kullanır. Oyuncuların kimlikleri olay anındaki kadrodan bulunur. Topun alıcıya ya da müdahale eden ayağa yaklaştığı an 50 milisaniyelik aralıklarla aranır.
- Alıcı ayağını geri çekerek pası yumuşatır. Çalımda futbolcu ağırlığını ters tarafa verir, topu rakibin uzağına açar. Yakın savunmacı ayağını uzatır. Yan yana koşan oyuncular topu korumak için omuzlarını kullanır.
- Temiz müdahalede savunmacı ayakta hamle yapar, rakip dengesini toplar. Yüksek veya uzaktaki toplar için bu hamle çizilmez. Faullerde mevcut kayma ve düşme hareketleri korunur.
- Top yerde aldığı yol kadar döner. Top kontrolü ve ikili mücadelede görsel top düzeltmesi en fazla 50 cm'dir. Yakınlaşan iki oyuncu arasındaki mesafe geçici olarak artırılır. Bu düzeltmeler yalnızca 3D çizime uygulanır. Çarpışma fiziği ve pozisyon sonuçları maç motorunda değişmez.

## 3. adım · Takım presi ve boş alan

- Hareket motoru açık oyunda birinci presçiyi mesafe farkı küçükken korur. Oyuncu kanattaki rakibe iç taraftan yaklaşır. Pres talimatı 4 veya 5 ise ikinci oyuncu kısa ve merkeze ilerleyen pasları tarar. Ulaşabileceği pas yolunda topun 3–6 m uzağına koşar. Uygun pas yoksa mevcut çapraz destek konumunu kullanır.
- Pas açısı kapanan orta saha veya hücum oyuncusu, dizilişteki hedefinin iki yanında 5,5 m mesafedeki seçenekleri karşılaştırır. Rakip baskısı, takım arkadaşlarının yakınlığı, saha sınırları ve ofsayt çizgisi hesaba katılır. Önceden belirlenmiş alıcı, verkaç, bindirme ve derin koşu hedefleri önceliklidir.
- Top kanada açıldığında savunmanın o taraftaki oyuncuları öne çıkar, uzak bek merkeze yaklaşarak kademeye girer. Duran top dizilişi ve adam adama markaj kendi hedeflerini kullanır.
- Bu değişiklikler yeni oluşturulan konum kayıtlarında hem 2D hem 3D görüntüye yansır. Daha önce saklanmış konumlar aynı kalır. Skoru, pas kararını ve faul sonucunu hesaplayan kurallar değişmedi.

## 4. adım · Maç ekranına entegrasyon

- Oynanmış maçın raporu ve özet bağlantıları yerinde kalır. **Tüm maçı izle** ve saniyeye bağlantı veren tekrarlar da canlı yayınla aynı sahayı kullanır.
- Dokunmatik küçük ekranlarda piksel oranı en çok 1 olur, seyirci sayısı yarıya düşer, gölge haritası ve kenar yumuşatma kapatılır. Kamera dışındaki tribün bölümleri ve futbolcuların modelleri çizilmez.
- Kaleci öne çıktığında topun kalecinin hizasından geçtiği an ve gol çizgisine ulaştığı an ayrı hesaplanır. Kurtarışta topun yüksekliği ve yanal mesafe, çökme, sıçrama veya yana uzanma hareketini belirler. Kayıtta şut yüksekliği bulunmadığında tahmini yükseklik kullanılır.
- Vuruş ayağı çıkış yönüne göre topun hangi tarafta kaldığından seçilir. Volede temas daha yüksektedir. Top yakınsa görüntüde eldivene veya krampona kısa süreyle yaklaştırılır. Olaylar, skor ve sunucudaki kayıt değişmez.
- Mevcut stat, çim, seyirci ve futbolcu dosyaları tarayıcıda çizilir. Maç başına yeni model, video veya kayıt üretilmez.

## 5. adım · Kaleci refleksleri, şut uçuşu ve koşu

- Şut ve kaleci hareketi olay sırasıyla eşleşir. Topun ayaktan çıkışı ve kaleciyle buluşması arasındaki süreye göre kalecinin yüklenme ve uzanma süresi ayarlanır. Kalecinin dağıtımı veya seken top vuruştan sonraki bir anda yeni şut gibi algılanırsa olay saati kullanılır.
- Topun dikey hareketi vuruş türüne, uçuş süresine ve hedef yüksekliğine bağlıdır. Yeterli konum verisi bulunan gol ve kurtarışlarda yatay hareket hafif yavaşlar. Vuruş ayağı belliyse falso eklenir. Direğe isabette motorun kaydettiği yükseklik korunur.
- Merkezden kornere çelinen bazı toplarda kalecinin uzanacağı yan, sekme yönünden tahmin edilir. Görüntüde eldivene doğru en fazla 1,45 m düzeltme uygulanır ve çelmeden sonra 0,25 saniyede kayıtlı yola dönülür. Seyrek örneklerde kalecinin tutuşu ve degajı aynı aralığa düşerse eldivenle top arasındaki derinlik farkı da düzeltilir.
- Adım döngüsü alınan mesafeyi izler. Oyuncu hızlanırken öne, dönüşte içe yatar. Omuzlar adımlara eşlik eder ve baş topa döner. Yakın kamera şut uçuşunda daha hızlı takip eder.
- Değişiklikler tarayıcıda hesaplanır. Sunucuda ek maç kaydı, video veya model depolanmaz.

## 6. adım · Top sürme ve ikili mücadeleler

- Canlı maç ve tekrarlar oyuncuların saha üzerindeki merkezleri arasında yaklaşık 72 cm mesafe bırakmaya çalışır. Kesişen koşularda oyuncular yana açılır. Kalecinin konumu korunur. Canlı ekranda oyundan atılan futbolcu diğerlerini itmez. Özellikle çizgi kenarlarında ve kalabalıkta uzuvlar hâlâ kesişebilir.
- Topu alan futbolcu ilk dokunuşta ayağını geri çeker. Çalımdan sonra top koşu adımlarına göre iki ayağın arasında hareket eder. Omuz temasında futbolcu dizini kırıp dengesini karşı ayağına aktarır.
- Yakın ve hızlı müdahalelerde yaklaşma hızı ve top mesafesi kayışı belirler. Yavaş yaklaşan oyuncu ayakta müdahale eder. Animasyon seçimi topu kimin kazandığını, faul kararını veya skoru değiştirmez.
- Canlı maç ve tam maç tekrarında mevcut kondisyon örnekleri adım uzunluğunu ve gövde eğimini etkiler. Eksik örnekte normal koşu korunur. Hız kayıtlı konumlardan hesaplanır. Maç kadrosu tekniği ve fiziksel gücü içermediğinden bu özellikler tahmin edilmez.
- Düzeltmeler 3D görünümdeki kareye uygulanır. 2D saha ve radar kayıtlı koordinatları kullanır. Sunucuya ek kayıt gönderilmez.

## Görsel yenileme

- Futbolcunun yüzü, teni, gözleri, saç ve sakalı, bilek bandı ve kramponları oyuncu kimliğinden üretilir. Boy, omuz, bel, boyun, kol ve bacak ölçüleri kimlik ve maç kadrosundaki mevkiyle belirlenir. Oyuncu değiştiğinde yedeğin kendi mevkisi kullanılır. Mevki eksik veya tanımsızsa eski kimlik ölçüleri korunur. Bu oranlar yalnızca görseldir. Forma takım tasarımını, eldivenler kaleci görevini izler. Kimlik bilgisi olmayan eski kayıtlarda taraf ve kadro sırası kullanılır.
- Yakın kamerada oyuncuya veya topu taşıyanın adına dokununca kartın portresi aynı modelden çizilir. Portre için ayrı ağ isteği yapılmaz. Portre çizilemezse mevcut metin kartı çalışır.
- Topta 12 beşgen ve 20 altıgen panel var. İki kalenin yan ve arka ağları, üst filesi ve destekleri ayrı biçimlendirilir. Çim üzerindeki temas gölgeleri düşük grafik ayarında da görünür. Yakın plan kamerası yüksek toplarda yükselir.
- Bu değişiklikler mevcut model ve maç verileriyle tarayıcıda çalışır. Sunucuya ilave dosya veya maç kaydı yazılmaz.

## Yüz, saç ve vücut ayrıntıları

- Mevcut oyuncuların teni, saç ve göz renkleri korunur. Kimlikten türetilen ölçüler boyun kalınlığını, elmacık kemiklerini, orta yüzdeki oranları, çeneyi, burun köprüsünü, dudakları, kaşları ve gözlerin eğimini belirler. Göz kırpma zamanı maç saatine bağlıdır.
- Yakın çekimlerde baş kemiğine bağlı `face.glb` kullanılır. Göz kapakları, kaşlar, çene ve dudaklar sekiz şeklin ağırlıklarıyla hareket eder. Bakış topun yönüne, yüz ifadesi efora ve mevcut maç hareketine göre değişir. Aynı ana geri sarıldığında mimik geçişleri yeniden hesaplanır.
- Geometri ortaktır. Her oyuncu kendi ifade ağırlıklarını ve malzemesini kullanır. Yüz dosyası yüklenemezse oyuncunun temel yüzü ve gözleri görünür. [Kaynak ve üretim adımları](../apps/web/public/3d/CREDITS.md)
- Boy ve vücut oranları görseldir. Omuz, bel, kol ve bacak kalınlıkları bağlanma pozunda uygulanır. Oyuncu değişiminde yeni ölçüler önceki oyuncunun ölçülerinin üzerine eklenmez. Kalecinin uzanma hedefi, skor ve diğer maç kararları mevcut maç kaydından gelir.
- Baş ve gövde farklı kemiklerle hareket eder. Başın yerel koordinatlarında ten rengi ve yüzey normalleri çene altında yumuşatılır. Forma ve yaka bu geçişin dışında kalır.
- Kıvırcık, taralı, topuz ve dağınık kısa saç modellerinde ek tutamlar tek geometriye yazılır. Tam maçta 18 metreden uzakta ayrıntı azaltılır. Portre çekilirken tam ayrıntı kullanılır. Oyuncu için ayrı model veya doku indirilmez.

## Sıradaki çalışmalar

1. Hızlı kenar çizgisi mücadelelerinde ve sıkışık ceza alanlarında kol ve bacak temaslarını iyileştir.
2. Hakemi, iki yardımcı hakemi ve ofsayt çizgisine göre hareketi ekle.
3. Gol sevincini, taraftar tepkilerini, tribün sesini ve müziği senkronize et. Canlı skor takibini kesmeden atlanabilir ağır çekim gol tekrarı sun.
4. Gündüz ve gece aydınlatmasını, yayın kamerasını ve mobil grafik seçimini birlikte ölç.

## Yayına almadan önce

- Aynı canlı maçı iki cihazda açıp 2D ve 3D saatlerini, gol duraklamasını, hız değişimini ve bağlantı yenilemeyi karşılaştır.
- Bir oyuncu değişikliği ve kırmızı karttan sonra kadroyu, sırt numaralarını ve radarı kontrol et.
- Düşük güçlü bir telefonda tam maç boyunca kare hızını, ısınmayı ve bellek kullanımını ölç. Gerekiyorsa gölge kalitesini ve çözünürlüğü düşür.

## Maç günü için web paketi

- Web, gerçek API ile derlenir (`VITE_API_MODE=real`). Mevcut canlı maç akışından beslenir. Bu paketin kullanımı için motor sürümünü veya veritabanını değiştirmek gerekmez. Yeni koşu temposu ve pres hedefleri ayrıca motor tarafında denenir.
- İlk kontrol sırasında iki tarayıcıyla aynı deneme maçına gir. Birinde 2D, diğerinde 3D açıkken süre ve skoru karşılaştır. `/api/matches/<id>/live` yanıtının arada bekletilmeden ulaştığını ve `/3d/` altındaki oyuncu, yüz, seyirci, stadyum ve çim dosyalarının doğru içerikle döndüğünü kontrol et.
- Yatay telefonda görünüm düğmesi skorun altındadır. Bağlantı yenilenince maç saatini ve skorunu tekrar kontrol et. 3D katmanı çalışmazsa aynı ekranda 2D izleme sürer.
- Topun panel kenarlarında ışık değişir. Kale çizgisine varışı ölçülebilen gollerde şut hızına bağlı bir dalga arka ağda yayılır. Pas alan oyuncu boş alanda koşu yönüne ilk dokunuş yapar. Saha çizgileri, biçim izleri ve kale önündeki aşınma aynı dokuya çizilir.
- Disk hesabında yayın dizinindeki boş alanı, eski sürümü, geçici dosyaları ve günlükleri ayrı kontrol et. Maç başına video kaydı oluşmaz. Özel animasyon dosyaları korunmalı. Geri dönüşte eski web paketi ve onun servis çalışanı birlikte kullanılmalı.

Mobil ekranda ve tarayıcının en fazla altı mantıksal işlemci bildirdiği cihazlarda düşük grafik profili kullanılır. Bu profil gölge haritasını ve kenar yumuşatmasını kapatır, piksel oranını 1 ile sınırlar ve seyirci sayısını azaltır. İşlemci sayısı grafik hızının doğrudan ölçümü değildir.
