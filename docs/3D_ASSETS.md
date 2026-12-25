# 3D gol tekrarı: görünüm, varlıklar ve plan

Hamıbıra kararı, 2026-12-03: 3D gol tekrarındaki kapsül figürler insan modeline, karanlık boşluk stadyuma dönüşecek. İş Halit'in (`apps/web`). Ücretsiz ya da ücretli varlıklar arasındaki seçimi Halit yapar. ROADMAP görevi: Faz 8 › "3D gol tekrarı görünümü".

Bu belgedeki linkler, fiyatlar ve animasyon adları 2026-12-03'te sitelerden okundu. itch.io'daki ücretli paketlerin lisans sayfaları açılamadı; satın almadan önce lisans okunmalı.

## Yüz ve saç (2026-12-23)

- **Kimlik** `face-look.ts`'dedir: ten, saç ve göz rengi birlikte seçilir (koyu tende sarı saç ve camgöbeği göz yüzü maskeye çeviriyordu), kesim ve yüz oranları oyuncunun kendi dizisinden gelir. Eski dizinin sırası korunur; tanınan oyuncunun ten tonu yerinde kalır. Gerçek kişiye benzetme yoktur.
- **Biçim (2026-12-24)** `head-bake.ts`: kafa artık tek ağın kodla çekiştirilmiş hâli değil, MakeHuman'ın CC0 hedeflerinin karışımıdır. `scripts/face-types.mjs` köken, yaş ve kemik yapısı ayrı 10 kafa tipi ile 21 tek ölçüyü (burun, çene, elmacık, kapak, dudak, asimetri…) tanımlar; oyuncu tenine uyan iki tipi ve ölçüleri karıştırır. Karışım kimlik değişince bir kez işlemcide hesaplanır, küçük bir dokuya yazılır; yüz, uzak baş ve saç kabuğu oradan okur. Boya dinlenme koordinatında kaldığı için kaş ve dudak biçimle birlikte gider.
- **Uzaklık** Uzakta da aynı kafa çizilir (10.072 yerine 1.960 üçgen, gürültüsüz boya); paket modelin yüzü yalnızca `face.glb` yüklenemezse görünür. Dudaklar sadeleştirmede kilitlidir, yoksa ağız yırtılır. Geçişte pay vardır (`scene.ts`: çıkış ×1,06, dönüş ×0,9).
- **Ten** `face.ts`: her projektörün ışığı derinin altında yayılır (`SKIN_LIGHT`), gölge sınırı kırmızı kanalda daha geniştir; alın sarımsı, orta yüz kızıl, alt yüz soğuktur. Gözenek parlamayı böler. **Ten atlası (2026-12-25)** `public/3d/skin.webp` (36 KB): MakeHuman'ın yedi CC0 erkek teni (dosyaların üstünde kamu malı damgası var) Blender'da başı saran silindire pişirilir (`scripts/bake-face-skin.py`), son kare Cycles kapanma gölgesidir. Karede renk değil, tenin kendi ortasına oranı durur; oyuncunun ten rengi onunla çarpılır, tanınan oyuncunun tonu değişmez. Her oyuncu bir genç, bir yaşlı teni yaşına göre karıştırır. Dosya yüklenemezse yüz eskisi gibi yalnızca kodla boyanır.
- **Saç** `hair.ts`: kafa derisinin 14 kat kopyasından oluşan kabuk. Boy, sıfır, tarama yönü ve doku gölgelendiricide uygulanır; tek geometri bütün oyuncularda ortaktır. Uzakta 3 kat, seyrek dizinle çizilir. Sıyıran açıdaki ayna payı kısıktır; yoksa saçın kenarı gece gri parlar. Kabukta türevle kabartma kullanılmaz: katmanlar arasında türev kopar ve siyah saç kumlanır. Topuz ve burgular ayrı parçadır (`hairPiece`).
- **İfade** `expression`: ağın kendi göz açıklığı şaşkın durur, dinlenirken kapak hafif iner ve ağız kapanır.

## Beden, şort ve ayakta duruş (2026-12-23)

- **Belden aşağısı koddan üretilir** (`lower-body.ts`): bacak, şort ve pantolon ayrı, iskelete kemikli yüzeylerdir. Paket modelin boyanıp şişirilen şortu, çorabı ve ayakkabısı çizilmez. Şort, bacak ve formanın eteği kalçada aynı kemik kuralını (`hipWeights`) kullanır; bacak kalkınca iç içe geçmezler.
- **Giydirme** `bottoms.ts`'dedir: şortun boyası ve kıvrımı, kalkan bacakta kumaşın sarkması, formanın eteğinin belin altına inmesi (`shirtDrop`; tasarımın yeri değişmez) ve iskelet ölçüsü (`athleteFrame`: omuz dar, kol biraz uzun, el küçük).
- **Duruş** `stance.ts`: bekleme klibi yerine bağlanma pozundan kurulan duruş; ayaklar sabit basar, ağırlık bir bacaktadır. Top 8–17 m yaklaşınca dizler yumuşar. Mixamo'nun `readyIdle` klibi artık kullanılmaz.

## Verkaç ve ara pası

- **V13** · Motor 0.53.0 açık oyunda pas başarılıysa kısa pas ve ceza sahasına pasla girme tercihlerinde önceki pasöre dönüşü, ara pası ve hızlı geçişte açık koridora koşabilen alıcıyı değerlendirir. Pasörün görüşü ve tekniği, koşucunun pozisyon alması, çalışma oranı, kararları ve hızı etkilidir. Koşu için beş yön değerlendirilir. Yerini koruyan oyuncuya ve geride kalan beke ileri koşu verilmez.
- Canlı izleme ve tekrar için başlangıç ve bitiş teması çözülebilen yerden paslarda top iki krampon arasında yavaşlayarak ilerler. Diğer oyuncuların hareketiyle kesişme varsa kısa bir yan adım uygulanır. Topun son konumunda iki kramponun da topuk ve burun açıklığı kontrol edilir. Temas çözülemezse kayıtlı rota korunur. Havadan toplar ve müdahale sonuçları bu düzeltmenin dışında kalır.
- Yeni simülasyonlarda alıcı değişirse sonraki olaylar ve skor da değişebilir. Arşivdeki maçın sonucu ve olayları yeniden hesaplanmaz.

## Taktiğe göre pas ve ilk kontrol

- **V12** · Motor 0.51.1 açık oyunda yerden pasın hızını ve ilk kontrol mesafesini o andaki tempo, pas stili, saha bölgesi, rakip mesafesi, teknik ve oyuncu talimatlarıyla hesaplar. Topu yeni kazanan takımın geçiş talimatı yalnızca kontra penceresinde etkilidir. Pası verenin ver-kaç koşusu yerini koruma ve beklerin geride kalma talimatına uyar.
- Canlı maç ve tekrar aynı `planFootwork` hesabını kullanır. Tek pas için birinci pası alan oyuncu sıradaki yerden pası vermeli, top hâlâ yaklaşmalı ve temas konumu ayağın erişiminde olmalı. Uygun durumda iç yüzle vuruş tek hareket olarak oynar. Ayrı bir kontrol varsa oyuncu sonraki pas yönüne açılır, baskıda topu rakibe uzak ayağına alır. İade pasında topu uzağa itmez.
- Taktik ve özellikler sunucuda kalır. Mevcut maçlar kayıtlı süreleriyle oynar. Kayıtta yeterli bilgi yoksa normal pas ve kontrol korunur. Temas eşikleri oyun ölçeğine göre ayarlanmıştır.

## Destek ayağı, kafa vuruşu ve vole

- **V8** · Son adımda destek ayağını topun yanına sabitle. Vuruş yönüne göre tabanı çevir, dizi bük ve yükü karşı omuzla dengele. Vuran bacağın topuğu önce kalçanın dışına yükselir. İki kemikli bacak çözümü, son salınımda kramponun yüzeyini topa getirir.
- **V9** · Orta ile şut aynı anda kaydedilebildiğinden `aerial.ts` yüksek topun alıcıya yaklaştığı kareyi bulur. `aerial-pose.ts` sıçrama, diz çekme, göğsü açma, alınla temas ve inişi oynatır. Mesafe, mevki ve kapanma hızına göre sahadaki bir rakip koşuyu karşılar. Yetişemeyen oyuncu açı kapatır. Kaleci ve kırmızı kart görenler aday değildir.
- **V10** · Motor, teknik ve çeviklikle ağırlıklandırdığı vuruş türünü kaydeder. Yalnızca `volley` için gelen top yüksek, çapraz ve yeterince uzaktan geliyorsa, vuruş yakındaysa ve rakiplerle arasında alan bulunan santrfor veya kanada geliyorsa yana yatarak makas oynatılır. Diğer volelerde bir ayak yerde kalır. Röveşata ayrı kalır.
- **V11** · Yerden vuruşlarda `shot-steps.ts` oyuncunun topa geliş yönü ve mesafesinden üç basış hesaplar. Son basışta destek ayağı topun yanında sabitken kalça ileri gider. Vuruşun ardından topuk kalkar, oyuncu vuran ayağa inip diziyle yükü alır. Standart sert şutta kramponun iç üstü, plase ve özel vuruşlarda kendi temas yüzeyleri kullanılır. Basışlar maç saatine bağlıdır ve iki devrede de şut yönünü izler.

Canlı izleme ile tekrarda aynı hesap kullanılır. Yükseklik veya yeterli kare bulunamayan pozisyonlarda eski animasyon korunur. Görselleştirme skora, maç simülasyonuna ve oyuncu özelliklerine müdahale etmez. Maç verisi kişisel oyun stili etiketi taşımadığı için savunma davranışı kayıttaki hareketten çıkarılır. Yeni model ve doku gerekmez.

## Şut tekniği ve vücut hareketi

- **V4 · Vuruş yüzeyi.** `technique.ts` plase için kalçayı ve ayağı açar. Ayak üstünde bilek aşağı bakar. Dış ayak için top vuran bacağın dışına kaçmış, rakip yakın ve koşu o tarafa yönelmiş olmalıdır. Alçak hedefte sert vuruşun yayı kısalır. Uzaktan, kaleye doğru ve güçlü bir serbest vuruşta ölü yaprak seçilebilir. Dönüşü düşüktür ve sınırlı yanal sapmanın ardından top hızla alçalır. Aynı vuruş her tekrarda aynı yolu izler.
- **V5 · Son adım.** Mesafe, mevki, koşu hızı, yanal hareket ve rakibin uzaklığı seçimde etkilidir. Baskı altında salınım kısalır. Oyuncunun mevcut koşu ritmi, kol hareketi ve biliniyorsa kondisyonu hazırlığı değiştirir. Maç kadrosunda kart puanları ve baskın ayak bilgisi yoktur. Vuruş ayağı topun oyuncuya göre konumundan çıkarılır.
- **V6 · Kaleci.** Topun ilk teğeti ve açısı, itiş öncesi ağırlık aktarımını yönlendirir. Kaleci falsolu veya az dönen topu daha geç okur. Seken topta ikinci hazırlık adımı atmaz. Kaydedilmiş kurtarış anı ve hedefi korunur.
- **V7 · İskelet.** Karşı omuz açılırken kalça gerilir, destek dizi yük alır. Önce kalça ve uyluk öne gelir, ardından diz açılır. Destek tabanı sabit kalır. Vuran ayağın bilek hedefi, görünür kramponun tepe noktalarının 11 cm yarıçaplı küreye ilk değdiği yerden hesaplanır. Bu hesap yalnızca teknik değiştiğinde tekrarlanır.

Bunlar 3D gösterim kararlarıdır. Sayılar oyun ölçeğine uyarlanmıştır. Kayıtlı skor, şut olayı, çarpışma ve varış anı korunur. Kafa, vole ve röveşata kendi animasyonlarını kullanır. Yeni model, hareket kaydı, doku veya sunucu verisi eklenmedi.

### Hareket referansları

- [Shan ve Westerhoff, 2005](https://pubmed.ncbi.nlm.nih.gov/15807377/) tam vücut hareketinde karşı omuz ile vuran kalçanın koordinasyonunu inceledi. [Kellis ve Katis, 2007](https://pmc.ncbi.nlm.nih.gov/articles/PMC3786235/) uyluk, alt bacak ve ayaktaki hızlanma sırasını özetliyor.
- [Nunome ve arkadaşları, 2002](https://pubmed.ncbi.nlm.nih.gov/12471312/) ve [Levanon ve Dapena, 1998](https://pubmed.ncbi.nlm.nih.gov/9624652/) üç boyutlu çekimlerle iç yüz ve ayak üstü vuruşları karşılaştırıyor. Plasede kalça dışa açılıyor, ayağın iç yüzü topa dönüyor ve ayak daha düşük hızla geliyor.
- [Az dönüşlü top deneyi, 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9182928/) ve [penaltılarda yön tahmini, 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6162804/) uçuş ve kaleci hareketi için referans alındı. Görsel sapma ve tepki süreleri bu oyuna özgü yaklaşık değerlerdir.

## Şutta temas ve vuruş sonrası adım

- **V1 · Temas.** Kontrol edilmiş topta son 150 ms boyunca konum sabit kalır. Gelen top hızlıysa hareket sürer. Vuruş anındaki hedef, 11 cm yarıçaplı top ile krampon yüzeyi arasındaki farkın 1 cm altında olmasıdır. İki ayak ve yerden pas için testler modelin krampon köşelerini ölçer.
- **V2 · Çıkış.** Top gelirken son iki örneğin şut hızını erkenden taşımaması için hazırlık ve çıkış ayrı hesaplanır. Krampon teması kısa süre görünür kalır. İlk ilerlemeyi ayak ile top aynı saatten hesaplar. Blokta ilk çarpmadan sonra kayıtlı sekme sürer. Direkte motorun uçuşu korunur. Canlı yayında iki çizim arasında atlanan temas bir kare gösterilir. Görüntü, top hedefine varmadan ortak saate döner.
- **V3 · Denge.** Sabit duran serbest vuruş ve penaltıda oyuncu topa çapraz yaklaşır. Açık oyunda son adım daha kısadır. Vuruşun devamında ağırlığı öne taşır ve koşu yoluna kademeli döner.

Hesap 3D gösterim içindir. Yakın konum veya uygun kayıt örneği yoksa hazırlık uygulanmaz. Kafa, vole ve röveşatada ayrı hareketler kullanılır.

## Şutun hazırlığı ve çıkış açısı

Ayakla vuruşta son adım temas saatine göre başlar. Kalça ve omuzlar ters yönlerde yüklenir. Destek ayağı topun yanına basar, diz geç açılır. Vuruş ayağının hedefine ulaşması için kalça ve diz açıları bacak uzunluklarına göre çözülür. Topu krampona taşımak gerekmez.

`strike.ts`, 3D gösterimde kayıtlı çıkış ve varış arasında topun yatay ilerlemesini hız kaybıyla hesaplar. Yükseklik, ilerleme oranı ile hedef yüksekliğinden türetilir. Mesafe ve güç yükselişi sınırlar. Çok kısa mesafede kayıtlı bekleme son kısma yayılır. Bunlar görsel tahminlerdir. Kafa, vole ve direkten dönen toplar kendi uçuşlarını korur. Veri yetersizse önceki yörünge kullanılır.

Çalımda omuz kalçadan önce yön değiştirir. Pası alanın ayağı topun bağıl hızına göre geri çekilir. Ayakta müdahalenin zamanını hesaplarken topun ve iki oyuncunun en uygun konumda olduğu aralık 10 ms adımlarla yeniden taranır. Sonuç, skor ve kayıt değişmez.

## Top sürme, fren ve kurtarış sonrası toparlanma

`gait.ts` aynı üç konum örneğinden dönüş açısını ve hız kaybını hesaplar. Son iki adım kısalır, kalça alçalır, ağırlık önce öndeki bacağa, sonra gövdenin altına gelen ayağa geçer. Ayak kilidi, itiş bitince bir sonraki basışa kadar tekrar güçlenmez.

Top sürüşünde dokunuş fazı adım döngüsünden gelir. Kısa temas sırasında kramponun gerçek konumu kullanılır. Arada top önce öne açılır, sonra koşucu topa yetişir. İki ayak farklı mesafeye iter. Baskı, dönüş ve fren mesafeyi kısaltır. Kayıtlı pas, şut ve mücadeleler önceliğini korur.

`clip.ts` kalecinin kurtarış anındaki yerini saklar. Yan dalıştan sonra önkol yerdeyken görüntü bu konumda kalır. Kaleci dizini altına toplayıp iki adımla kayıttaki konumuna döner. Yeni şut, pas veya özel animasyon varsa bu bekleme uygulanmaz. Yüksek top inişinde ayaklar farklı zamanlarda yük alır. Değişiklikler izleyiciye aittir, maç kaydına veri eklenmez.

## Koşu karakteri, vuruş ve ikinci hamle

`gait.ts` oyuncu kimliğinden sabit bir adım temposu, kol salınımı, gövde eğimi ve diz yüksekliği üretir. Yön değişiminden önceki ve sonraki iki kısa hareket vektörü, omuzların açısı ve destek adımını belirler. Durma ve ışınlanma örnekleri dışarıda kalır.

`clip.ts` vuruşun başlangıcını saklar. Krampon düzeltmesi sönerken top serbest uçuş mesafesini korur. Kaleci hedefi bulunmayan pas ve şutlarda ilk 400 ms içindeki hareket, kayda sınırlı bir sürükleme düzeltmesiyle bağlanır.

Sert ve gövdeye yakın tutuşlarda eller ikinci kez kapanır. Kayıtta kurtarışın hemen ardından iki saniye içinde rakip tekrar vurursa kaleci önceki inişten yeni hedefe geçer. İkinci bir şut üretilmez. Mevcut motorun pas ve kornerle biten kurtarışlarına ikinci şut eklenmez. Tüm değişiklikler izleyicide çalışır ve yeni varlık gerektirmez.

## Destek ayağı, omuz mücadelesi ve kramponlar

`footwork.ts` koşarken ön taban ve topuk yüksekliğini ölçer. Kalça ve diz için iki kemikli ters kinematik kullanır. Kramponun açısı korunur, ayak yükselince veya maç saati atlayınca destek bırakılır. Dar alanda rakibe göre omuz ve dirsek yönü seçilir. Yük, mesafe ve yaklaşma hızına bağlıdır. Hemen ardından vuruş gereken müdahaleler ayakta yapılır. Standart kaleci modelinde önkolun çime gelişi, dizlerin toplanması ve ağırlığın ele geçişi hesaplanan düşme süresine bağlıdır.

`boots.ts` her saha yuvası için ayrı renk paleti kullanır. İki krampon aynı malzemeyi paylaşır. Oyuncu kimliği dört panel deseninden birini belirler. Taban, bağcıklar ve dişler aynı geometriye eklenir. Ek doku indirilmez. Krampon ve eldiven altı gölgeler mevcut gölge grubuna eklenir, düşük grafik ayarında kapalıdır.

## Top sürme ve kaleci teması

Top sürerken iki kramponun konumu modelden okunur. Dokunuş sırasında topu öne gelen krampon yönlendirir. Arada top hızla orantılı açılır, basan ayak geri giderken top ileri yuvarlanır. Pas alıcısının topu erken çekmesini önlemek için maç kaydında 0,16 saniye önce ve sonra top ile oyuncunun göreli hareketi kontrol edilir. Dönüş ekseni görsel temaslardan sonra hesaplanır.

Standart kaleci modelinde omuzlar, kol uzunluğunu koruyarak eldivenleri topa yöneltir. Alçak tutuşta bir diz yere yaklaşır. Yana uçuşta itişten sonra kalça yüksekliği yerçekimiyle değişir. İnişte çim sınırı ve dizlerin katlanması toparlanmayı belirler. İşlemler tarayıcıda yapılır. Kayıt, şut sonucu ve skor değişmez.

## Kaleci refleksi, sert şut ve depar

Yakın şutta kaleci vuruş öncesi en fazla 66 cm öne çıkar ve dizlerini kırar. Yönlü uzanma şut çıktıktan sonra başlar. Yana çelmede en az 1,2 m uzanıyorsa eldiven teması orta parmağın ucundan hesaplanır. Bu eklem yoksa önceki bilek konumu kullanılır. Sert vuruşta ilk hızla birlikte ilk 200 ms içindeki ortalama hız da ölçülür. Daha hızlı çıkışta sürükleme artar, varış zamanı ve sonuç kayıttan gelir.

Depar başında ve frenlemede adım boyu kısalır. Diz, ayak bileği, kol ve gövde açıları hız değişimine bağlıdır. Yeni animasyon dosyası yoktur.

## Canlı maç ve tam tekrarda kademe

Hücumcu, bulunduğu hizada ve önünde üçer pas seçeneğini savunmacı ve takım arkadaşlarının konumlarına göre karşılaştırır. Top kaybından sonraki beş saniyede baskıya gitmeyenler merkeze ve kendi kalelerine yaklaşır. Hat derinliği için savunmacıların ortadaki konumu kullanılır. Kesişen iki koşunun yaklaşma mesafesi, sonraki örnek ve kalan hız payıyla sınırlanır.

Kornere giden kurtarışta kayıt topu kaleciyle aynı yerde gösteriyorsa çelme yönü ilk 0,75 saniyedeki çıkıştan alınır. Eldivenin erişimi direkler ve tepki süresiyle sınırlıdır. Çelmeden sonra top kısa bir yayla kayda döner. Göğüste tutuş ve yakın blok ayrı kalır. Bu hareketler kayıtlı sonucu değiştirmez.

`cover.ts` her saniye için konum kaydının yakın çevresinde baskı, kademe, çapraz koşu ve uzak direk görevlerini hesaplar. Topun yakınında, hızlı deparlarda ve duran toplarda kayıt önceliklidir. Kaleci, top, olay sırası ve sonuç korunur. 3D radar aynı yerleşimi kullanır. Bu işlem yalnızca 3D izleyicide yapılır. Sunucuda yeni konum kaydı oluşmaz.

Özel sekiz yönlü klipler bulunmadığında yakın savunmacılar `football-pose.ts` içindeki kısa yan ve geri adımları kullanır. Üst tribün korkuluğundaki pankartlar takımın adı ve giydiği forma renkleri ile mevcut seyirci dokusuna çizilir. Bu sabit şerit, menajerin stadyum süsleri için ayrılan yerlere ve haklara dokunmaz. Yeni dosya indirilmez.

## Halit'in vereceği kararlar

Bu dört karar verildi (bkz. Yapılanlar). **Yeni kararlar** (kavga, kafa vuruşu, kaleci, tribün): [Kavga, kafa vuruşu, kaleci ve tribün: yeni seçenekler](#kavga-kafa-vuruşu-kaleci-ve-tribün-yeni-seçenekler-hamıbıra-2026-12-04).

1. **Ücretsiz set mi, ücretli kısa yol mu?** (aşağıda A ve B seçenekleri)
2. **Kafa vuruşu ve kaleci hareketleri nereden gelecek?** Ücretsiz Quaternius kütüphanelerinde yoklar. Seçenekler: Mixamo (ücretsiz ama dosyalar repoya konamaz), ücretli paket, ya da şimdilik yedek hareket (zıplama, yana kaçış).
3. **Duran toptan gelen gollerde tekrar nereden başlasın?** Şu an GAME_DESIGN kuralı gereği golden 12 sn önce başlıyor. Korner golünde bu sürenin çoğu oyuncuların korneri beklemesiyle geçiyor (aşağıda hata 2). Kural değişecekse GAME_DESIGN güncellenir.
4. **Stadyum nasıl olsun?** Gerçek stadyum panoraması (en ucuzu), 3D tribün, ya da ikisi birden.

## Yapılanlar (Halit, 2026-12-03)

Seçenek A (ücretsiz CC0) uygulandı. `apps/web/public/3d/`: `player.glb` (oyuncu modeli + 10 animasyon, ~330 KB), `stadium.jpg` (Stadium 01 panoraması, ~0,9 MB), `grass.webp` (çim, ~70 KB), `CREDITS.md`. Toplam ~1,4 MB.

- **Model:** `Superhero_Male`; gövde bağlanma pozundaki yüksekliğe göre forma, şort, tozluk, krampon ve ten bölgelerine ayrıldı, her bölge ayrı malzeme. Forma deseni (`kitPattern`: düz, çizgili, ikiye bölünmüş, çapraz şerit, göğüs bandı) gölgelendiricide çizilir: ana renk zemin, ikinci renk desen; şort ikinci renk, tozluk ana renk. İki saç modeli ve dört ten rengi oyunculara yuvaya göre (rastgelesiz) dağıtılır.
- **Kaleci forması:** iki takımın ana renginden en uzak hazır renk; iki kaleci de birbirinden ayrı (`players.ts` › `keeperKits`). GAME_DESIGN'da kural yok, görsel seçim.
- **Animasyonlar:** duruş, yürüme, koşu, sprint hıza göre karışır; animasyon hızı oyuncunun hızına göre ölçeklenir. Olaylardan (`clip.ts` › `clipActions`): pas / orta / şut / duran top → vuruş (bacak elle döndürülür; ücretsiz sette futbol vuruşu yok), havadan gelen topa şut → kafa (zıplama), kurtarış ve yenilen gol → kaleci uçuşu (yuvarlanma), müdahale ve faul → kayma, faule uğrayan → düşme, golü atan → sevinç. Hepsi maç saatine bağlı: ağır çekimde yavaşlar, durunca durur.
- **Stadyum:** panorama hem arka plan hem ışık kaynağı; zemin 400 m, çimi `turf.ts` kodla üretir (yaprak dokusu, sahanın ton ve yıpranma haritası, çizgiler; yakın planda gerçek yapraklar). `grass.webp` yalnızca sahaya çıkış sahnesinde kullanılır.
- **Yedekler:** model yüklenemezse kapsül, panorama yoksa koyu arka plan, çim dokusu yoksa çıkış sahnesinde düz yeşil.
- **Yeniden üretmek:** paketler indirilip bir klasöre açılır, `node apps/web/scripts/build-3d.mjs "<klasör>"`. Panorama ve çim bir kez `sharp` ile küçültüldü (4096×2048 JPG kalite 78, 512×512 WebP kalite 80).
- **Sonraya kalanlar:** 3D tribün ve seyirci, Mixamo'dan kafa ve kaleci hareketleri (kararlar gereği).

## Kavga, kafa vuruşu, kaleci ve tribün: yeni seçenekler (Hamıbıra, 2026-12-04)

Kullanıcı isteğiyle araştırıldı (3D kavga tekrarı geldikten sonra; bkz. GAME_DESIGN › Derbiler › Kavga). Şu an kavgada itme kollar ve gövde elle döndürülerek yapılıyor (`players.ts` › `shovePose`), düşme `Hit_Knockback`; kafa vuruşu zıplama, kaleci uçuşu yuvarlanma; stadyum yalnızca panorama.

Bulut oturumundan Quaternius dışındaki itch.io sayfaları, CGTrader, 80.lv ve Adobe açılmadı; ⚠ işaretlilerin bilgisi arama sonuçlarından, **indirmeden ya da satın almadan önce lisans kendi sayfasında okunmalı**. Lisans kuralları aşağıdaki "Lisans kuralları" bölümündeki gibi: CC0 / CC-BY repoya girer; Mixamo ve "ticari kullanım serbest" deyip dağıtım izni vermeyenler `apps/web/public/3d/private/`'a (dosya yoksa kod bugünkü harekete düşer).

### Halit'in vereceği kararlar

**Verilen kararlar (Halit, 2026-12-04):** (1) kavga hareketleri yalnızca Quaternius UAL2 ücretsiz sürümünden (a); (2) tek yumruk: yalnızca doğrudan kırmızı gören başlatan, ötekiler iter; (3) kafa vuruşu ve kaleci Mixamo'dan (b), dosyalar `apps/web/public/3d/private/`; (4) tribün kodla + Quaternius Background Posed Humans seyirci (a), golde küçük zıplama; (5) Halit kendi bilgisayarında yapar. Görev: ROADMAP Faz 8 › 3D kavga, kafa vuruşu, kaleci ve tribün.

1. **Kavga hareketleri nereden?** (a) yalnızca Quaternius UAL2 ücretsiz sürümü (yere düşüp sırt üstü yatma, yumruk), (b) + Mixamo (itme, itilme tepkisi, tartışma; `private/`), (c) + oudarya Human Basics (2,5 $, CC0). **Öneri:** önce (a), yetmezse (b).
2. **Kavgada yumruk olsun mu?** Ücretsiz sette `MELEE_HOOK` (kroşe) var. **Öneri:** yalnızca doğrudan kırmızı gören başlatan, tek yumruk; ötekiler iter. Hayır denirse yalnızca itme ve düşme kalır.
3. **Kafa vuruşu ve kaleci nereden?** (a) Anderson Rohr'un ücretsiz futbol paketi (iskelet uyarlaması gerekir), (b) Mixamo (`private/`), (c) ücretli kaleci paketi (73 $). **Öneri:** (b) ya da (a); para en son.
4. **Tribün ve seyirci nasıl?** (a) tribün kodla çizilir (basamaklar, takım renkli, dosya yok) + Quaternius Background Posed Humans seyirci (CC0, tek modelden çok kopya: `InstancedMesh`, rastgelesiz renk), (b) hazır tribün modeli (OpenGameArt CC0 ⚠ ya da 5–10 $ ücretli), (c) ayrıca Rohr'un seyirci hareketleri (alkış, sevinç; yalnızca kameraya yakın sıralar, telefonda ağır). **Öneri:** (a); gol anında seyirciye kodla küçük bir zıplama.
5. **Kim yapar?** Dönüştürme scripti (`apps/web/scripts/build-3d.mjs`) paketlerin indirildiği klasörde çalışır, bulut oturumu oraya erişemez: Halit kendi bilgisayarında ya da Hamıbıra kendi bilgisayarına indirip. Kodla çizilen tribün dosya gerektirmez; Halit isterse Hamıbıra yazabilir.

### Kavga

| Paket                                                                                                                         | Fiyat / lisans                                                                       | Ne var                                                                                                                                                                                      | Not                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Quaternius – Universal Animation Library 2](https://quaternius.itch.io/universal-animation-library-2) (zaten kullanılan set) | Ücretsiz sürüm, CC0; kaynaklı sürüm 14,99 $                                          | Ücretsiz sürümde `MELEE_HOOK` + `MELEE_HOOK_REC` (kroşe ve toparlanma), `KNOCKBACK` (geri savrulma), `LAYFACEUP` (sırt üstü yatma). Adlar itch.io'daki görselden okundu                     | En kolayı: paket zaten indirilmiş, `build-3d.mjs`'teki listeye eklenir. "İtme" adlı hareket ücretli sürümde de görünmüyor |
| [oudarya – Human Basics](https://oudarya.itch.io/human-basics) ⚠                                                              | En az 2,5 $, CC0                                                                     | Yakın dövüş vuruşları, bloklar, darbe yeme, düşme, tekme yeme, ölüm hareketleri; FBX (Blender)                                                                                              | İskeleti bilinmiyor, uyarlama gerekebilir. Daha büyük "Basics Plus" sürümü de var                                         |
| [Rokoko – 13 ücretsiz kavga hareketi](https://www.rokoko.com/resources/rokoko-mocap-13-free-fight-animations) ⚠               | Ücretsiz; Rokoko'nun öteki ücretsiz paketleri "ticari dahil her projede" diyor       | Gerçek hareket kaydı (mocap) dövüş hareketleri; öteki paketleri FBX, Mixamo / Unreal / HumanIK iskeletleriyle                                                                               | Dağıtım izni yazmıyor: `private/`                                                                                         |
| [Mixamo](https://www.mixamo.com) ⚠                                                                                            | Ücretsiz (Adobe hesabı); oyunda kullanmak serbest, ham dosyayı dağıtmak yasak        | En zengin seçenek: itme, itilme tepkileri, tartışma, sinirli el kol hareketleri, kafa atma (adlar bulut oturumundan doğrulanamadı; sitede "push", "shoved", "arguing", "angry" diye aranır) | `private/`. Quaternius iskeletiyle uyumlu (UAL2 sayfası)                                                                  |
| [Rancid Milk – CMU hareketleri](https://80.lv/articles/extensive-library-of-free-mocap-character-animations) ⚠                | Ücretsiz; paket lisansı açık değil. Kaynağı CMU: ticari üründe kullanılır, satılamaz | İki kişilik etkileşimler dahil çok sayıda kayıt; FBX                                                                                                                                        | Lisans belirsiz: önerilmez                                                                                                |

### Kafa vuruşu ve kaleci

| Paket                                                                                                                                      | Fiyat / lisans                                                                | Ne var                                                                                    | Not                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [Anderson Rohr – futbol paketi](https://80.lv/articles/get-this-free-soccer-mocap-animation-pack-with-dribbles-juggling-more/) (Gumroad) ⚠ | İstediğin kadar öde (0 olur); ticari kullanım serbest, isim vermek gerekmiyor | Yaklaşık 3 dk: dripling, top sektirme, şut, **kaleci kurtarışları**, savunma. FBX, 60 fps | İskelet iClone / Unreal 5 (Manny) / Rokoko: Blender'da uyarlama gerekir. Dağıtım izni okunmalı |
| [Mixamo](https://www.mixamo.com) ⚠                                                                                                         | Yukarıdaki gibi                                                               | Kafa vuruşu, kaleci uçuşu ve topu tutma (sitede "header", "goalkeeper" diye aranır)       | `private/`                                                                                     |
| [CGTrader – Goalkeeper Diving 7in1](https://www.cgtrader.com/3d-model-collections/goalkeeper-diving-7in1) ⚠                                | 73 $, "royalty free"                                                          | 7 kaleci uçuşu, mocap, FBX                                                                | Ücretli: `private/`                                                                            |
| [CGTrader – Soccer Animations Pack](https://www.cgtrader.com/3d-models/character/other/soccer-animations-pack) ⚠                           | Ücretli (fiyat okunamadı)                                                     | 28 hareket: kalecilik, taç, uçuşlar; Mixamo Y-Bot'a uygulanmış                            | Ücretli: `private/`                                                                            |

Daha önce listelenen ücretli futbol paketleri (Seçenek B) de geçerli.

### Tribün ve seyirci

| Ne                    | Paket                                                                                                                        | Fiyat / lisans                                        | Not                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Seyirci               | [Quaternius – Background Posed Humans](https://quaternius.com/packs/backgroundposedhumans.html)                              | Ücretsiz, CC0                                         | 20 farklı pozda insan, 8 saç; hareketsiz, dokusuz; FBX / OBJ / Blend (GLB'ye çevrilir). `InstancedMesh` ile binlerce seyirci telefonda da olur |
| Seyirci hareketleri   | [Anderson Rohr – seyirci tepkileri](https://80.lv/articles/check-out-these-free-crowd-reaction-mocap-animations) (Gumroad) ⚠ | İstediğin kadar öde; ticari kullanım serbest, isimsiz | 22 hareket (alkış, sevinç, sallanma, telefon); iskelet Rohr'un öteki paketleri gibi, uyarlama gerekir                                          |
| Tribün                | Kodla çizilir                                                                                                                | —                                                     | Basamaklı bloklar, koltuk renkleri takım renginden; dosya yok, boyut bütçesine girmez                                                          |
| Tribün (hazır)        | [OpenGameArt – Low Poly Arena Assets](https://opengameart.org/node/187778) ⚠                                                 | CC0 görünüyor                                         | İçeriği ve biçimi okunamadı. Ücretlide 5–10 $ tribün paketleri Seçenek B'de                                                                    |
| Sevimli yedek seyirci | [Kenney – Mini Characters](https://kenney.nl/assets/mini-characters)                                                         | Ücretsiz, CC0                                         | Hareketli, kısa boylu; oyuncu modeliyle tarz uymayabilir                                                                                       |

**Yapılanlar (Halit, 2026-12-04):** Kavga: yumruk UAL2 `Melee_Hook` (`punch`), yere yığılma UAL1 `Death01` (`knockdown`), kalkma UAL2 `LayToIdle` (`getup`); `LAYFACEUP` ücretsiz sürümde yok. `player.glb` ~383 KB oldu (+41 KB). Yumruk yalnızca kavgayı başlatan doğrudan kırmızı gördüyse (kavganın kartlarında kırmızısı var, sarısı yok); yiyen 2,4 sn yığılır, 1,2 sn yatar, 1,5 sn'de kalkar. Tribün `goal3d/stands.ts`: dört kenarda 10 sıra, yanlar taç çizgisinden 10 m, kale arkaları kale çizgisinden 26 m geride (kale arkası kamerası 22 m'de); yaklaşık 3.000 seyirci, kale arkaları kendi takımının, yanların %70'i ev sahibinin; golde 6 sn zıplama (gölgelendiricide). Seyirci Background Posed Humans'tan 8 poz (`crowd.glb`, 83 KB, poz başına ~330 üçgen; `scripts/build-crowd.mjs`), tişört köşeleri takım rengine boyanır; model yoksa basit figür.

**Mixamo (Halit, 2026-12-05):** Soccer Game Pack'in tamamı bağlandı (43 hareket, taç dahil; liste ve kullanılmayanlar `scripts/build-3d-mixamo.mjs`'in başında, ROADMAP › Notlar). Yeniden üretmek: `node apps/web/scripts/build-3d-mixamo.mjs "<KAGZ 3D kaynak>/mixamo/pack"`; çıktı ~3,7 MB (sunucu gzip'le ~490 KB).

**Mixamo (Halit, 2026-12-04):** Soccer Game Pack'ten `header soccerball`, `goalkeeper diving save`, `goalkeeper catch`; `scripts/build-3d-mixamo.mjs` Mixamo iskeletinden modelin iskeletine uyarlar (kemiklerin dünya dönüşü bağlanma pozuna göre farkla taşınır; ölçülen sapma 0–4°), kaleci uçuşunun aynasını da üretir (`keeperDiveLeft` / `keeperDiveRight`). Çıktı `public/3d/private/mixamo.json` (~330 KB, repoda değil); `assets.ts` varsa yükler, yoksa yedekler (zıplama, yuvarlanma) oynar. Görsel seçimler (GAME_DESIGN'da yok): kurtarıştan önceki şutun xG'si 0,1'in altındaysa kaleci topu tutar, değilse uçar (`clip.ts` › `CATCH_MAX_XG`); kaleci uçarken ve tutarken sahaya döner, top hangi yanındaysa o yana uçar (`players.ts` › `diveSideOf`). **Vole ve rövaşata** (2026-12-04): aynı paketten `kick soccerball` (`volley`) ve `scissor kick` (`bicycle`); olay anı ayağın en yükseğe çıktığı kare. Motor şut olayına `shotKind` yazınca kullanılır (GAME_DESIGN › Vuruş tipi); Mixamo yoksa vole elle vuruş, rövaşata zıplama olur. Yayın: dosya sunucuda `/opt/kagz/app/apps/web/public/3d/private/mixamo.json`'a elle kopyalanır, ardından güncelleme betiği; `git pull` dokunmaz, derleme içine alır.

İlgili açık iş: motor artık konum karelerine top yüksekliğini yazıyor (`PositionFrame.ballHeight`, desimetre), 2D maç ekranı kullanıyor; 3D tekrar hâlâ olaylardan tahmin ediyor (`clip.ts` › `ballHeight`). İstenirse 3D de motorun yüksekliğine geçer.

## İlk durum (2026-12-03, değişiklikten önce)

- Kod: `apps/web/src/features/goal3d/` (`scene.ts` sahne ve kameralar, `clip.ts` zamanlama ve top yüksekliği, `Goal3DViewer.tsx`), sayfa `apps/web/src/pages/Goal3DPage.tsx`.
- Oyuncular kapsül; golü atan sarı halkalı. Ağır çekim, üç kamera, durdur / baştan oynat / yarım hız çalışıyor. Telefonda yatay görünüm düzgün.
- **Motordan gelen veri:** saniyede 2 kare (`FRAME_INTERVAL_SECONDS = 0.5`) top ve 22 oyuncunun sahadaki `x, y` konumu; olaylar (`pass`, `cross`, `shot`, `save`, `tackle`, `foul`, `corner`, `freeKick`, `goal` …; `t`, `side`, `playerId`, `xg`, `difficulty`). **Yok:** topun yüksekliği, şut türü (kafa / vole), oyuncunun baktığı yön. Ekran bunları tahmin eder.

### Bilinen hatalar

Mock'taki örnek: `fx-5` maçı, 36. dakika golü (`/matches/fx-5/3d?t=2149.9`). Olaylar: `corner` 2126,5 sn, `cross` ve `shot` 2148,9 sn, `goal` 2149,9 sn.

1. **Top havada asılı kalıyor.** `clip.ts` › `ballHeight`, `corner` (ve `freeKick`) olayından bir sonraki olaya kadar topa yay çizdiriyor. Motor `corner` olayını top köşeye konunca yayar; orta `cross` olayıyla açılır. Arada 22 sn var, top bu süre boyunca havada süzülüyor. Düzeltme: bekleme sırasında top yerde durmalı; yay yalnızca ortada (`cross`, zaten var) ya da kısa aralıkta çizilmeli.
2. **Duran top gollerinde tekrarın çoğu boş.** Tekrar golden 12 sn önce başladığı için ilk 11 sn oyuncular kıpırdamadan korneri bekliyor. Öneri: pencerede bir korner ya da serbest vuruş bekleyişi varsa tekrar, vuruştan 2–3 sn önce başlasın. GAME_DESIGN › 3D gol tekrarı kuralını değiştirir (karar 3).
3. **Kale arkası kamerası, top köşedeyken kaleyi göstermiyor.** `scene.ts` › `cameraTarget` (`behindGoal`): kamera kale çizgisi boyunca yana bakıyor, kale kadraj dışında, ekranın yarısı karanlık boşluk.

## Seçenek A: Ücretsiz set (önerilen başlangıç)

Hepsi **CC0**: repoya konur, isim vermek gerekmez.

| Ne                         | Paket                                                                                                                                                                                          | Not                                                                                                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Oyuncu modeli              | [Quaternius – Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) ([indir](https://quaternius.itch.io/universal-base-characters))                            | 6 karakter, insan iskeleti, FBX ve glTF. Karakter başına ortalama 13 bin üçgen (22 oyuncu için telefonda denenmeli). Ücretsiz sürüm 122 MB zip; kaynak dosyalı sürüm ücretli |
| Temel animasyonlar         | [Quaternius – Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) ([indir](https://quaternius.itch.io/universal-animation-library))                      | 120+ animasyon; ücretsiz sürümde 45 tanesi. FBX ve GLB. Base Characters ile aynı iskelet; Mixamo iskeletiyle uyumlu                                                          |
| Ek animasyonlar            | [Quaternius – Universal Animation Library 2](https://quaternius.com/packs/universalanimationlibrary2.html) ([indir](https://quaternius.itch.io/universal-animation-library-2))                 | 130+ animasyon; ücretsiz sürümde yaklaşık %70'i                                                                                                                              |
| Animasyonlara göz atmak    | [Quaternius animasyon önizleyicisi](https://quaternius.com/animviewer.html)                                                                                                                    | İki kütüphanenin bütün hareketleri; indirmeden bakılır                                                                                                                       |
| Seyirci                    | [Quaternius – Background Posed Humans](https://quaternius.com/packs/backgroundposedhumans.html)                                                                                                | Poz vermiş 20 insan, 8 saç; FBX / OBJ / Blend (GLB'ye çevrilir)                                                                                                              |
| Stadyum arka planı ve ışık | Poly Haven: [Stadium 01](https://polyhaven.com/a/stadium_01), [Orlando Stadium](https://polyhaven.com/a/orlando_stadium), [Suburban Soccer Park](https://polyhaven.com/a/suburban_soccer_park) | Gerçek stadyum panoraması (HDRI). Işık için 1K HDR, arka plan için JPG yeter                                                                                                 |
| Çim                        | ambientCG: [Grass005](https://ambientcg.com/view?id=Grass005) (temiz, kısa çim), [Grass004](https://ambientcg.com/view?id=Grass004)                                                            |                                                                                                                                                                              |
| Top, projektör             | Poly Haven: [Football](https://polyhaven.com/a/football), [Flood Lights](https://polyhaven.com/a/flood_lights)                                                                                 |                                                                                                                                                                              |
| Kale, yedek kulübesi       | OpenGameArt: [soccerGoal](https://opengameart.org/content/soccergoal) (gerçek ölçülerde), [Bench Soccer](https://opengameart.org/content/bench-soccer)                                         |                                                                                                                                                                              |

Ücretsiz yedek karakterler (daha basit, blok tarzı): [Kenney – Animated Characters Protagonists](https://kenney.nl/assets/animated-characters-protagonists), [Retro](https://kenney.nl/assets/animated-characters-retro), [Survivors](https://kenney.nl/assets/animated-characters-survivors); sevimli kısa boylu: [Kenney – Mini Characters](https://kenney.nl/assets/mini-characters). Daha eski ama hafif: [Quaternius – Ultimate Modular Men](https://quaternius.com/packs/ultimatemodularcharacters.html) (11 karakter, 24 animasyon, glTF).

**Eksik kalanlar:** kafa vuruşu, kaleci uçuşu ve topu tutma. [Mixamo](https://www.mixamo.com) (Adobe hesabıyla ücretsiz; "soccer", "goalkeeper" diye aranır) bunları kapatabilir, ama dosyaları repoya konamaz (bkz. Lisans).

### Oyun olayı → animasyon eşlemesi

Adlar Quaternius önizleyicisinden okundu (UAL1 = ilk kütüphane, UAL2 = ikinci). Hangisinin ücretsiz sürümde olduğu indirince görülür.

| Ekranda                    | Animasyon                                                                         |
| -------------------------- | --------------------------------------------------------------------------------- |
| Duruş                      | UAL1 `Idle`, `Idle_Tired`, `Idle_LookAround`                                      |
| Yürüme / koşu / sprint     | UAL1 `Walk`, `Jog_Fwd` (8 yönde jog var), `Sprint`; UAL2 `Walk_Fwd`               |
| Pas, şut, orta             | UAL1 `Kick` (dövüş tekmesi olabilir; önizleyicide bakılmalı)                      |
| Kafa vuruşu                | Yok. Yedek: UAL1 `Jump`; asıl: Mixamo ya da ücretli paket                         |
| Kaleci uçuşu / kurtarış    | Yok. Yedek: UAL1 `Dodge_Left` / `Dodge_Right`, `Roll`; asıl: Mixamo ya da ücretli |
| Kalecinin topu elle atması | UAL2 `OverhandThrow`                                                              |
| Kayarak müdahale           | UAL2 `Slide` (`Slide_Start`, `Slide_Exit`)                                        |
| Faul, düşme                | UAL2 `Hit_Knockback`, `LiftAir_Fall`; UAL1 `Hit_Chest`                            |
| Gol sevinci                | UAL1 `Celebration`, `Dance`, `BackFlip`; UAL2 `Yes`                               |
| Dönüş                      | UAL1 `Turn90_L/R`; UAL2 `Turn180_L/R_RM`                                          |

## Seçenek B: Ücretli kısa yol

itch.io fiyatları. **Lisanslar okunamadı**: satın almadan önce web oyununda kullanıma izin verdiği ve dosyaların paylaşımını yasaklayıp yasaklamadığı kontrol edilmeli. Paylaşımı yasaklıyorsa dosyalar repoya girmez (bkz. Dosyalar nereye › Repoya girmeyen dosyalar).

| Paket                                                                                                               | Fiyat  | İçerik                                                          |
| ------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------- |
| [Soccer / Football 3D Starter Kit](https://tuhinansu-gourav.itch.io/soccer-football-3d-starter-kit)                 | 49 $   | Forvet + kaleci (her biri 25 animasyon), kale filesi, top, kupa |
| [Stylized 3D Soccer Striker "Volt"](https://tuhinansu-gourav.itch.io/stylized-3d-soccer-striker-volt)               | 24 $   | Forvet, 25 animasyon, 11 renk alanı                             |
| [Stylized 3D Soccer Goalkeeper "Aegis"](https://tuhinansu-gourav.itch.io/stylized-3d-soccer-goalkeeper-aegis)       | 24 $   | Kaleci ve defans, 25 animasyon                                  |
| [Stylized Football & Characters Asset Pack](https://5-dollar-store.itch.io/stylized-football-characters-asset-pack) | 5 $    | 4 karakter, stadyum, ses efektleri                              |
| [Soccer Stadium – 8 Grandstand and Pitch Props](https://irchris5.itch.io/soccer-stadium-grandstand-props)           | 4,99 $ | Tribün, saha, kale, projektör parçaları (GLB)                   |
| [Pro Sports Stadiums](https://josephpodado.itch.io/pro-sports-stadiums)                                             | 9,99 $ | Gerçek boyutta futbol stadyumu, modüler tribün                  |
| [Stylized Sports Stadium Arena + Crowd](https://tuhinansu-gourav.itch.io/stylized-sports-stadium-arena-3d-pack)     | 29 $   | 360° arena, kale, seyirci                                       |
| [Football Stadium Pack – Lowpoly Voxel](https://mrmgames.itch.io/football-stadium-pack-lowpoly-voxel)               | 20 $   | Modüler voxel stadyum                                           |

Ücretsiz görünen stadyum: [European Stadium Pack](https://torftorf1.itch.io/european-stadium-pack) (16 low-poly stadyum; lisansı okunmalı).

Daha pahalı genel marketler: [Superhive – Soccer Players Rigged & Animated](https://superhivemarket.com/products/soccer-players-low-poly-rigged-animated) (40 $), [TurboSquid – low poly soccer player](https://www.turbosquid.com/3d-model/low-poly/soccer-player) (15–40 $). Özel model ısmarlamak (Fiverr vb.) 100–400 $ ve 2–3 hafta.

### Sketchfab (ücretsiz, CC-BY: yapımcının adı `CREDITS.md`'ye yazılır)

- [Low poly stadium/sports arena seats](https://sketchfab.com/3d-models/low-poly-stadiumsports-arena-seats-6bbe4c85d2a4489dbe5918831be5d886) (3.880 üçgen)
- [Low Quality Soccer Stadium](https://sketchfab.com/3d-models/low-quality-soccer-stadium-5155a9a81eca4b95b39cce313350ca2f) (11 bin üçgen)
- [Low Poly Football Stadium](https://sketchfab.com/3d-models/low-poly-football-stadium-2ef76246010e435eafb316539cd9c260) (22 bin üçgen)
- [Goalkeeper Stylized – Rig and Animation](https://sketchfab.com/3d-models/goalkeeper-stylized-rig-and-animation-7de86f9c36f84152a777f27a73646ada) (17 bin üçgen, 1 animasyon)

Bakılamayanlar (bot koruması): [Poly Pizza](https://poly.pizza/search/soccer), [Fab](https://www.fab.com).

## Lisans kuralları (repo herkese açık)

| Lisans                   | Ne yapılır                                                                    |
| ------------------------ | ----------------------------------------------------------------------------- |
| CC0                      | Repoya konur. `CREDITS.md`'ye kaynak yazmak iyi olur                          |
| CC-BY                    | Repoya konur; `CREDITS.md`'ye yapımcı, link ve lisans yazılır                 |
| CC-BY-SA                 | Kaçınılır (türetilen dosya da aynı lisansla paylaşılmak zorunda)              |
| Mixamo, ücretli paketler | Repoya konmaz. Oyunda kullanmak serbest, ham dosyaları dağıtmak genelde yasak |

Bilerek listeye alınmayanlar: gerçek futbolcu modelleri (benzerlik hakkı), Character Creator ile yapılmış modeller (Reallusion lisansı), açıklaması lisansıyla çelişen modeller (ör. CC-BY görünüp "internete yüklemek yasak" diyenler).

## Dosyalar nereye

**Ham indirilenler repoya girmez.** Zip, FBX ve `.blend` dosyaları Halit'in bilgisayarında ya da ortak bir klasörde durur; indirme linkleri `CREDITS.md`'de olduğu için yeniden indirilebilir. Repoya yalnızca işlenmiş, küçültülmüş dosyalar girer:

```
apps/web/public/3d/
  player.glb                ← oyuncu modeli + kullanılan animasyonlar (meshopt)
  stadium.jpg               ← panorama: arka plan ve ışık (HDR gerekmedi)
  grass.webp                ← çim
  CREDITS.md                ← her dosyanın kaynağı, yapımcısı, lisansı, indirme linki
```

İleride tribün ve seyirci eklenirse aynı klasöre (`stands.glb`, `crowd.glb`).

- Vite `public/` içindekini olduğu gibi yayına kopyalar; kod `/3d/...` adresinden, yalnızca 3D sayfası açılınca yükler (Three.js gibi).
- **Boyut bütçesi:** toplam 10 MB'ın altı. Git LFS kullanılmaz (herkese açık repoda indirme kotası dolar); dosyalar küçük tutulur.
- **PWA:** `vite.config.ts` › `workbox` şu an yalnızca js / css / html önbelleğe alıyor; GLB ve HDR telefona zorla inmesin diye böyle kalmalı.
- `.gitattributes`'a `*.glb binary`, `*.hdr binary`, `*.webp binary`, `*.jpg binary` eklenir.

### Repoya girmeyen dosyalar (Mixamo, ücretli paketler)

- `apps/web/public/3d/private/` altına konur; klasör `.gitignore`'a eklenir.
- Yerelde her geliştirici kendisi koyar; yayında repo dışındaki yayın scripti sunucuya kopyalar.
- **Dosya yoksa kod ücretsiz animasyona (ya da kapsüle) düşer.** CI, testler ve dosyası olmayan geliştirici etkilenmez.

### Dönüştürme

1. Blender'da FBX → GLB; kullanılacak animasyonlar tek iskelette, tek dosyada birleştirilir.
2. [glTF Transform](https://gltf-transform.dev) ile sıkıştırma, ör. `gltf-transform optimize in.glb out.glb --compress meshopt --texture-compress webp`. Meshopt kullanılırsa Three.js'te `GLTFLoader` için `MeshoptDecoder` açılır.
3. Adımlar `apps/web/scripts/` altında bir scriptte toplanırsa güncelleme tek komut olur.

## Halit'in Claude'u için

Bu bölüm Halit'in Claude oturumu içindir. Halit bu işi açtığında:

1. **Önce oku:** bu belge, `apps/web/src/features/goal3d/*` ve testleri, `docs/GAME_DESIGN.md` › 3D gol tekrarı, ROADMAP › Faz 8 › 3D gol tekrarı görünümü.
2. **Halit'e durumu sade bir dille anlat:** şu an ne var (kapsüller, karanlık boşluk), hedef ne (stilize low-poly insanlar, stadyum; FIFA gerçekçiliği değil), neden asıl işin animasyon olduğu (motor yalnızca konum veriyor). İstersen web'i mock modda açıp `fx-5` golünün 3D tekrarından ekran görüntüsü göster.
3. **Kararları tek tek sor** (yukarıdaki dört karar). Her birinde seçenekleri, maliyetini ve artısını eksisini kısaca söyle; önerini belirt ama kararı Halit versin. Para harcanacak ya da lisans belirsizse kendin karar verme.
4. **Satın almadan önce lisansı oku ve özetle:** web oyununda kullanım serbest mi, dosyalar herkese açık repoya konabilir mi, isim vermek gerekiyor mu.
5. **Sıra:**
   - İlk PR: bilinen hata 1 ve 3 (`ballHeight` bekleyişte topu yerde tutsun; kale arkası kamerası kaleyi kadrajda tutsun) ve testleri. Hata 2 yalnızca Halit karar verip GAME_DESIGN güncellenince.
   - İkinci PR: varlıklar ve görünüm. Dosyalar Halit'in bilgisayarında olduğu için dönüştürme orada yapılır; bulut oturumu indirme klasörüne erişemez.
6. **Uygulama notları:**
   - 22 oyuncu tek model ve tek iskeleti paylaşır; her oyuncuya bir `AnimationMixer`.
   - Hız, ardışık iki kareden hesaplanır; duruş / yürüme / koşu / sprint arasında yumuşak geçiş (crossfade). Ayak kaymasın diye animasyon hızı oyuncunun gerçek hızına göre ölçeklenir.
   - Oyuncu koştuğu yöne, dururken topa doğru yumuşakça döner.
   - Olaya bağlı tek seferlik hareketler (vuruş, kafa, kurtarış, müdahale, sevinç) temas anı olay saatine (`t`) denk gelecek şekilde başlatılır.
   - Forma, şort ve tozluk ayrı malzeme; renkler kulübün `primaryColor` / `secondaryColor` ve `kitPattern` alanlarından. Takım başına doku gerekmez.
   - Model ya da animasyon yüklenemezse ve WebGL yoksa bugünkü davranış (kapsül / "Bu cihaz 3D çizemiyor") korunur. Three.js ve varlıklar yalnızca 3D sayfası açılınca yüklenir.
   - Telefonda (390 px, yatay) akıcılık denenir; gerekirse daha hafif model ya da uzaktaki oyunculara basit model (LOD).
7. **Motora ve sunucuya dokunma.** Top yüksekliği ya da şut türü (kafa / vole) gerekirse ROADMAP Notlar'a `@B:` yaz: motor bunları konum karelerine ve olaylara isteğe bağlı alan olarak ekleyebilir (GAME_DESIGN: "Motor ileride yükseklik verirse o kullanılır").
8. Bitince ROADMAP kutuları işaretlenir, `CREDITS.md` doldurulur.
