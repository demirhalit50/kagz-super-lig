# Arkadaş Ligi – Oyun Tasarım Dokümanı

Bu dosya oyunun kuralları ve sayıları için tek kaynaktır. Buradaki tüm sayılar başlangıç değeridir; hepsi maç motorunda binlerce sezon simüle edilerek ayarlanacak ve canlıda `settings` tablosundan okunacak.

## Genel bakış

12 arkadaşla başlayıp 20–25 kişiye kadar büyüyebilecek, herkesin kendi kulübünü yönettiği, tarayıcıdan ve telefondan oynanan, maçları sunucuda belirli saatlerde simüle edilen kapalı bir futbol menajerlik ligi. Her kullanıcı kulübün başkanı ve menajeridir: taktiği kurar, kadroyu yönetir, açık artırmadan oyuncu alır, antrenör kiralar, PAF takımında genç yetiştirir, stadyumu büyütür.

Tasarımın dört ilkesi:

- **Adalet:** Kimse parayla ya da bilgiyle diğerlerinden kalıcı olarak kopamaz. Transfer açık artırması, ortak gelir ve maaş tavanı bunun için var.
- **Kartopu önleme:** Başarı avantaj getirir ama bu avantaj azalan getiriyle büyür. Sonda kalan takımın 1–2 sezonda toparlanma yolu her zaman açık olmalı.
- **Görünürlük:** Oyuncu bir şeyin neden olduğunu bir ekranda görebilmeli. Gizli değerler olabilir, ama sonuçları (gelişim geçmişi, maç istatistiği) her zaman görünür.
- **Hikâye:** Son dakika golüyle potansiyeli artan genç, 33 yaşında oyun kurucuya dönüşen kanat, ucuza kapılan wonderkid. Sistemler arkadaşlar arasında anlatılacak anlar üretmeli.

## Lig ve sezon yapısı

Tek lig, 12 takım, çift devreli fikstür: sezon 22 hafta sürer. Haftada üç maç günüyle (**Pazartesi, Çarşamba ve Cuma 22:00**, Halit kararı, 2026-12-13; `league.matchdayCron` = `0 22 * * 1,3,5`; önce haftada bir, Cuma) bir sezon gerçek zamanda yaklaşık 2 ay sürer. Kullanıcı sayısı 12'nin altında kalırsa boş yerleri bot takımlar doldurur.

**Oyun haftası (Halit kararı, 2026-12-13):** Haftada bir maç ligi çok uzattığı için maç günleri üçe çıktı, ama oyunun içinde iki maç arası **bir hafta** sayılır: oyuncular maçlar arasında bir haftalık dinlenme ve antrenman yapar, her sezon oyun içinde bir yıl gibi geçer. Gerçekte 2–3 gün olan aranın bir hafta gibi işlemesi için günle ölçülen sayılar üçe bölündü ya da üçle çarpıldı: kondisyon toparlanması günde 10 → 30 puan, sakatlık süreleri üçte bire (en çok 20 → 7 gün; kaçırılan maç sayısı aynı kalır), özellik antrenmanında +5 için gereken gün 7 → 2. Sezonun toplam gelişimi değişmez (pay, kalan günlere bölünür). Yaş, sözleşme ve sezonluk sayılar sezona bağlı olduğu için değişmez. **Sezon ortasında geçiş:** admin panelindeki **Kalan maçları yeni takvime taşı** işlemi (gerekçe ve sezon numarasıyla, işlem kaydına yazılır) oynanmış, kilitli ve kilidine bir saatten az kalmış maçları yerinde bırakır; kalan her maç günü sırayla `league.matchdayCron`'un bir sonraki anına kayar (aynı maç, tohumu, taktikleri ve iddiaları kalır; hafta numarası değişmez). Devre arası korunur; başlamamış kupa turları yeni haftasından sonraki kupa gününe, açılmamış kış transfer dönemi yeni devre arasına kayar. Yeni günlere 2 saatten yakın kalan dostluk maçı taşınmaz, önizlemede sayısı yazar.

**Bot takımlar (Halit kararı, 2026-12-01):** Admin, panelden bot takım oluşturabilir. Her botun bir gücü vardır; kadro normal oyuncu üreticisiyle kurulur ve ilk 11'in ortalama MY'si seçilen güce yakın olur. Sezon sürerken oluşturulan bot fikstürü bozmamak için **sonraki sezon** lige ve kupaya katılır. Toplam kulüp sayısı `settings` › `league.maxClubs` (varsayılan 25) ile sınırlıdır.

| Güç       | İlk 11 ortalama MY (`settings` › `bot.strength.*`) |
| --------- | -------------------------------------------------- |
| Çok zayıf | 55                                                 |
| Zayıf     | 62                                                 |
| Orta      | 68                                                 |
| Güçlü     | 74                                                 |
| Çok güçlü | 80                                                 |

**Değişti (Halit kararı, 2026-12-05):** Takımlar çok zayıf geliyordu (kadro ortalaması ~54, en zayıf oyuncu ~31). Bot güçleri 10 MY yükseldi (önce 45 / 52 / 58 / 64 / 70); başlangıç A takımı kuralı için bkz. Oyuncu modeli › Başlangıç A takımı.

**Bot formasyonu (kullanıcı kararı, 2026-12-17):** Menajeri olmayan kulüp (bot) kendi sabit formasyonunu oynar; otomatik dizilimi (maçta, maç önündeki muhtemel 11'de) o formasyonla kurulur. Formasyon `settings` › `bot.formations` havuzundan (varsayılan 4-2-3-1, 4-3-3, 5-3-2, 5-4-1) kulübün kimliğiyle çekilir: `sha256("kagz-bot-formation:v1:" + kulüp kimliği)` özetinin ilk 8 onaltılık hanesinin havuz uzunluğuna bölümünden kalan. Kulüp kimliği herkese açık olduğu için herkes doğrulayabilir; havuz değişmedikçe botun formasyonu hiç değişmez, böylece taktik uyumu kaybı yaşamaz. Menajerli kulübün taktiği kayıtlı değilse otomatik dizilimi 4-4-2 kalır. Neden: botlar hep 4-4-2 oynarken birçok formasyon onlara karşı kolay puan alıyordu (bkz. Taktik ve maç motoru › Formasyonda sayı üstünlüğü). Ölçüm (her bot formasyonuna karşı kullanıcının 11 formasyonu, hücre başına 800 maç, kullanıcının maç başı puanı): 4-4-2 bota karşı ortalama 1,42 (en iyi karşılık 4-3-1-2 ve 5-3-2 1,50); 4-2-3-1'e 1,36 (en iyi 4-4-1-1 1,46), 4-3-3'e 1,34 (4-3-1-2 ve 5-4-1 1,40), 5-4-1'e 1,34 (4-3-3, 5-3-2, 4-4-1-1 1,41), 5-3-2'ye 1,30 (4-3-1-2 1,37). Havuzun ortalaması 1,33: botlar maç başına ~0,09 puan güçlenir, her botun karşılığı ayrıdır ve rakibin formasyonu maç önünde okunmalıdır. Geçişte son 10 maçını 4-4-2 oynamış botlar yeni formasyonlarına birkaç maç alışır (taktik uyumu, ilk maçta en çok %6).

| Kural            | Başlangıç değeri                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Takım sayısı     | 12 (eksikler bot)                                                                                                              |
| Maç günleri      | Haftada 3, sabit saat                                                                                                          |
| Taktik teslimi   | Kilit yok (Halit kararı, 2026-12-05): taktik maç başlayana kadar değiştirilebilir. Teslim etmeyen son kaydettiği taktiği oynar |
| A takım kadrosu  | En az 18, en fazla 25 oyuncu                                                                                                   |
| PAF kadrosu      | En fazla 15 oyuncu, 21 yaş ve altı                                                                                             |
| Puan             | Galibiyet 3, beraberlik 1                                                                                                      |
| Puan eşitliğinde | İkili averaj, genel averaj, atılan gol, kura sırası                                                                            |

**Eksikleri dolduran botlar (Hamıbıra kararı, 2026-12-01):** Sezon başlarken kulüp sayısı 12'nin (`settings` › `league.teams`) altındaysa eksikler otomatik bot takımla tamamlanır. Kulüp sayısı tekse bir bot daha eklenir: bay haftası olmaz, herkes her hafta oynar. Bu botların ilk 11 gücü, kullanıcı takımlarının ortalamasının 5 MY altındadır (`league.fillBotOffset`): bot dolgu takımıdır, şampiyonluğu belirlememelidir. Herkes botlarla ikişer kez oynadığı için kullanıcılar arasında adildir. **Değişti (Halit kararı, 2026-12-04):** Admin yeni sezon formunda kaç bot ekleneceğini kendisi yazar (varsayılan 0); otomatik doldurma yalnızca bu sayı verilmezse (ör. ilk kurulumda) çalışır. Kulüp sayısı tek kalabilir: her hafta bir takım bay geçer. Toplam yine `league.maxClubs`ı aşamaz; iki lig seçilirse bot eklenmez.

**Fikstür kurası (Hamıbıra kararı, 2026-12-01):** Çift devrede herkes herkesle bir evinde bir deplasmanda oynar; kura yalnızca sırayı belirler. Kura doğrulanabilir ve yeniden çekilemez: tohumu yalnızca herkesin bildiği verilerden türetilir.

- Kura tohumu = sha256(`kagz-fixture-draw:v1|<sezon>|<kulüp id'leri, sıralı>|<önceki sezon özeti>`). Önceki sezon özeti, o sezonun bütün maç tohumlarının (sıralı) sha256'sıdır; maç tohumları maçlar oynandıkça açıklandığı için yeni sezonun kurası son maç oynanmadan bilinemez. İlk sezonda özet yerine `genesis:<tuz>` yazılır (Halit kararı, 2026-12-06): tuz 1. sezon başlarken rastgele üretilir ve işlem kaydında yayımlanır; böylece her **Ligi sıfırla** sonrası eşleşmeler farklı çıkar, kura yine doğrulanabilir. Sezonun fikstürü yeniden çekilirse (takım silme, yeniden başlatma) aynı tuz kullanılır.
- Başlangıç tarihi tohuma girmez (tarihi admin seçer; tarih deneyerek kura seçilemesin).
- Kura sırası: kulüpler sha256(`<tohum>:<kulüp id>`) değerine göre dizilir; fikstür bu sırayla kurulur. Tohum işlem kaydında yayımlanır, isteyen aynı fikstürü yeniden hesaplar.
- Haftalar sırayla maç günlerine düşer (`league.matchdayCron`, `league.timezone`).

**Puan eşitliği: ikili averaj (Hamıbıra kararı, 2026-12-05; 2026-12-01 kuralının yerine, Süper Lig usulü):** Puanı eşit takımlar şu sırayla ayrılır:

1. **Kendi aralarındaki maçlar** (ikili averaj): bu maçlardan bir mini tablo kurulur; önce aralarındaki puan, sonra aralarındaki averaj, sonra aralarında atılan gol. Üç ya da daha çok takım eşitse mini tablo hepsinin birbirleriyle oynadığı maçlardan kurulur. Mini tablo yalnızca bir kısmını ayırırsa, eşit kalanlara yalnızca kendi maçlarıyla yeniden bakılır.
2. **Genel averaj**, sonra **genel atılan gol.**
3. **Kura sırası:** kimse değiştiremez, herkes doğrulayabilir (kulüp adı ya da sırası kullanılmaz).

İkili averaj yalnızca eşit takımların aralarındaki **bütün maçlar oynandıysa** uygulanır (her takım diğerleriyle hem içeride hem dışarıda oynamış olmalı). Sezon ortasında rövanş henüz oynanmadıysa o an genel averaja bakılır; tek maçla erken karar verilmez. Admin'in iptal ettiği maç beklenmez. Aynı sıra sezon içinde de geçerlidir (kupa kurası, play-off ve sezon sonu gibi kurallar lig sırasını kullanır); PAF ligi tablosu da aynı kurallarla sıralanır.

**Günlük gelişim (kullanıcı isteği, 2026-12-05; sayılar Hamıbıra kararı):**

- Oyuncular her gün antrenman yapar: gelişim, sezonun ilk maç gününden sonraki her gün lig saatiyle 06:00'da (`development.dailyHour`) bir kez işlenir. Formül yukarıdakidir; her gün bir haftalık gelişimin bir payı uygulanır (sapma da o payla küçülür).
- **Pay:** sezonun henüz işlenmemiş haftalık gelişimi, bugünden son lig maç gününe kadar kalan günlere eşit bölünür. Böylece sezonun toplamı değişmez (22 hafta); takvim değişse ya da sunucu bir gün çalışmasa kalan günlerin payı biraz büyür. Sezon kapanırken artan pay tek adımda işlenir.
- S (süre) ve M (maç puanı) kulübün oynanmış son 4 lig maçına bakar.
- **Maç puanı M:** son 4 lig maçındaki puan ortalaması 6,5'ten her 1 puan yukarıda %10 hızlı, aşağıda %10 yavaş gelişim; ×0,85 ile ×1,15 arası (`development.ratingEffect`). Ör. 7,5 ortalama ×1,10; 5,5 ortalama ×0,90. Puanı olmayan (oynamayan, PAF oyuncusu) ×1.
- Antrenman odağı değişikliği ertesi sabahki antrenmanda geçerli olur.
- **Günlük antrenman raporu:** menajer her sabah antrenman sayfasında o günün antrenmanında özelliği ya da MY'si artan oyuncularını görür (A takım ve PAF ayrı sekmede; ana sayfada kısa kart). Rapor yalnızca kulübün sahibine açıktır ve gizli değer (PO, GK, ham ilerleme) göstermez; özellik değişimleri ara puanlıdır (ekranda +1, +2 …; bkz. Oyuncu modeli › Ara puanlar).
- Gelişim okları (oyuncu sayfası) günlük kayıtlarda da her lig haftasının son kaydıyla karşılaştırır: "son 4 haftanın" değişimi.

**Özellik antrenmanı (kullanıcı isteği, 2026-12-05; sayılar `settings` › `attributeTraining.*`):**

- Kulübün **6 antrenman puanı** vardır; puanlar **en çok 3 oyuncuya** dağıtılır. Her oyuncu tek bir özellik çalışır (A takım ya da PAF).
- Bütün puanlarla (6) çalışılan özellik **2 antrenman gününde** (oyun içinde 1 hafta, yani iki maç arası; Halit kararı 2026-12-13, önce 7 gün) 1 artar (1–20 ölçeğinde; ekranda +5). Süre puanla ters orantılıdır: 3 puan 2 hafta, 2 puan 3 hafta, 1 puan 6 hafta. **Değişti (kullanıcı kararı, 2026-12-09):** önce 28 gündü (4 hafta; 1 puanla 24 hafta); antrenman çok uzun sürüyor ve neredeyse hissedilmiyordu (kulübün sezonluk kapasitesi ~6 tam puan, yani ~+6 MY'ydi). Kapasite 4 katına çıktı: tam kullanan kulüp sezonda ~24 tam puan kazanır; kadronun ortalaması sezonda ~1 MY daha fazla artar. Potansiyel sınırı aynen geçerlidir: antrenman oyuncuyu yalnızca potansiyeline daha çabuk götürür.
- **Artış gün gün gelir (kullanıcı kararı, 2026-12-09):** özellik antrenmanın sonunda tek seferde +5 artmaz. Her antrenman gününün payı (6 puanla 1/2) o sabah özelliğin ilerlemesine eklenir; ilerleme normal gelişimle ortaktır ve ara puan olarak görünür (bkz. Oyuncu modeli › Ara puanlar). Ekranda 6 puanla her gün yaklaşık +2–3, 2 günde toplam +5.
- İlerleme her sabah lig saatiyle `development.dailyHour`'da işlenir; sezon dışında da (ilk maç gününden önce ve sezon arasında) durmaz (kullanıcı isteği, 2026-12-09). Sezon içinde günlük gelişimle aynı anda, ondan önce işlenir; özellik antrenmanı normal gelişime eklenir ve yaşa ya da gizli değerlere bağlı değildir. Puan değiştirilirse antrenman kaldığı yerden sürer. Özellik değiştirilir ya da antrenman yarıda bitirilirse o güne kadar işlenen ara puanlar oyuncuda kalır; yeni antrenman sıfırdan başlar.
- **Kendiliğinden devam (kullanıcı kararı, 2026-12-09):** Antrenman +5'i (1 tam puan) verince bitmez: o tur tamamlanır (raporda "+5"), antrenman aynı özellikte, aynı puanla yeni tura geçer. Menajer antrenmanı istediği an bitirir ya da değiştirir. Önce +5'ten sonra biter, puanlar geri gelirdi; her hafta yeniden kurmak gerekmesin diye değişti.
- Antrenman yalnızca şu durumlarda kendiliğinden biter ve **puanlar geri gelir:** özellik 20'ye varınca ya da potansiyel sınırına gelince. Potansiyel sınırı aşılmaz: tam puan artışı MY'yi potansiyelin üstüne çıkaracaksa özellik o tam puanın hemen altında durur (ara puan en çok +4), antrenman biter ve puanlar geri gelir ("sınırda, durdu").
- 20'deki özellik çalışılamaz; saha oyuncusu kalecilik özelliği çalışamaz. Oyuncu kulüpten ayrılırsa antrenmanı biter.
- Menajer antrenman sayfasında puanları dağıtır, turun ilerlemesini ve sıradaki +5'e kalan günü görür. Her günün artışı o günün antrenman raporuna da girer. Oyuncu seçerken ve antrenmandaki oyuncuda oyuncunun MY'si ve potansiyel aralığı (profildeki açık aralık) görünür (kullanıcı isteği, 2026-12-08).

**Başlangıç kadroları:** İlk sezonda her takıma toplam gücü eşit, rastgele üretilmiş 20 kişilik bir kadro verilir. Kadroları kişiselleştirmek için de büyük bir açılış açık artırması yapılır. Herkes aynı bütçeyle başlar.

**Sezon döngüsü:**

1. **Sezon öncesi (1 hafta):** Yaz açık artırması, PAF'a yeni gençler, antrenör sözleşmeleri, hazırlık maçları.
2. **İlk yarı (11 hafta):** Maçlar, günlük gelişim (antrenman).
3. **Devre arası (birkaç gün):** Kısa kış açık artırması.
4. **İkinci yarı (11 hafta):** Maçlar, günlük gelişim (antrenman).
5. **Sezon sonu:** Ödüller, yaşlanma ve emeklilik, sözleşme bitişleri.

**İki lig ve düşme-çıkma (Halit kararı, 2026-12-01):** Varsayılan tek lig. İkinci lig isteğe bağlıdır: admin yeni sezonu başlatırken "İki lig" seçer ve her kulübü Süper Lig ya da 1. Lig'e atar (her işlem işlem kaydına düşer). Lig büyüklüğü sabit değildir; her lig kendisine atanan kulüplerle çift devreli oynar, her ligde en az 2 kulüp olur.

- **Sezon sonu:** Süper Lig'in son 2 takımı düşer, 1. Lig'in ilk 2 takımı çıkar (`league.relegationSpots`). Ayrıca Süper Lig'in sondan 3.'sü ile 1. Lig'in 3.'sü tek maçlık play-off oynar (`league.playoff`): tarafsız saha, berabere biterse uzatma ve penaltı (kupadaki gibi); kazanan gelecek sezon Süper Lig'de oynar. Lig küçükse düşen sayısı küçük ligin yarısına kısılır, play-off'a yer kalmazsa oynanmaz.
- **Öneri:** Admin formu önceden doldurulur: iki lig oynandıysa düşme-çıkma ve play-off sonucu, tek lig oynandıysa puan tablosunun üst yarısı Süper Lig'e. Lige yeni giren kulüpler 1. Lig'e önerilir. Admin öneriyi değiştirebilir.
- **Ekonomi:** 1. Lig'de maç geliri, yayın geliri ve sezon sonu sıralama ödülü Süper Lig'in %60'ıdır (`league.firstDivisionIncomeFactor`).
- **Ortak olanlar:** Lig kupası, sezon ödülleri ve iddia iki lige ortaktır. Kupada "ligde daha altta" sırası için 1. Lig takımları Süper Lig'in altında sayılır (genel sıra: Süper Lig sırası, sonra 1. Lig sırası).

Ligle paralel, tek maçlık eleme turlarıyla oynanan bir lig kupası da olacak: zayıf takımların sürpriz yapma şansı burada daha yüksek.

**Lig kupası (Halit kararı, 2026-12-01):**

- **Katılım (takım sayısından bağımsız):** Ligdeki tüm takımlar 1. turda oynar; takım sayısı tekse ligde en altta olan bay geçer. 1. turdan çıkanlar bir sonraki 2'nin kuvvetine (4, 8, 16, 32) en iyi kaybedenlerle ("şanslı kaybeden") tamamlanır; sonra normal eleme. Örnekler: 12 takım → 6 galip + 2 şanslı kaybeden çeyrek finale; 13 → 6 + 1 bay + 1; 16 → 8 galip; 20 → 10 + 6 son 16'ya; 24 → 12 + 4.
- **Şanslı kaybeden sırası:** Önce penaltılarla elenenler, sonra en az farkla kaybedenler, sonra en çok gol atanlar, sonra ligde daha altta olanlar.
- **Kura ve saha:** Her turun kurası, fikstür gibi doğrulanabilir seed'le önceki tur bitince çekilir. Ligde daha altta olan takım iç sahada oynar. Final tarafsız sahada oynanır (ev sahibi avantajı yok).
- **Takvim:** Lig maç günlerinden ayrı, Perşembe 21:00. Turlar sezona eşit aralıkla yayılır (k. tur ≈ lig haftası × k / (tur sayısı + 1)); 22 haftalık sezonda 4 tur: 4., 9., 13. ve 18. haftadan sonra.
- **Beraberlik:** 2×15 dakika uzatma; yine eşitse penaltı atışları (atanın bitiriciliği ve kalecinin özellikleri etkiler).
- **Kupa ateşi:** Ligde en az 4 sıra aşağıda olan takım o maçta tüm özelliklere +0,5 alır. Sıraya kurada değil **maç kilitlenirken** bakılır (kullanıcı isteği, 2026-12-08; önce kurada sabitleniyordu, 1. turun kurası sezon başında herkes 0 puandayken çekildiği için takım rastgele çıkıyordu): alan takım ev sahibi de deplasman da olabilir. İki takımdan biri ligde henüz maç oynamadıysa kupa ateşi yoktur. Kupa ekranında maç kilitlenene kadar o anki sıraya göre alacak olan takım görünür; sıra değişirse o da değişir.
- **Ödül:** Tur geçen kulübe 0,5 mn, finalde kaybedene 1 mn, şampiyona 2 mn.
- Kupa maçları lig puan tablosunu etkilemez. Sayılar `settings`'tedir.

**Gol ve asist krallığı (Halit kararı, 2026-12-06):** Puan tablosunun altında sezonun gol krallığı ve asist krallığı listelenir (ilk 10). Yalnızca lig maçları sayılır; kupa, play-off ve penaltı atışları sayılmaz, kendi kalesine gol kimsenin golü değildir. Asist golün asistidir (maç olayındaki pası veren). Eşitlikte daha az maç oynayan önde. İki lig varken her ligin listesi ayrıdır. Herkese açıktır.

**Oyuncu ve kadro değerleri (kullanıcı isteği, 2026-12-08):**

- **Oyuncu değeri:** Oyuncunun güncel taban fiyatıdır (bkz. Transfer: açık artırma › Taban fiyat): MY ve yaştan hesaplanır, MY artınca yükselir, yaşlandıkça düşer. Açık artırmadaki taban fiyatla aynı sayıdır. Herkese açıktır; oyuncu profilinde ve kadro listesinde görünür.
- **Kadro değeri:** Kulübün oyuncularının değerleri toplamıdır; A takım ve PAF ayrı ayrı ve toplam olarak gösterilir. Havuza konmuş oyuncu satılana kadar kulübünde olduğu için sayılır.
- **Kıyas:** Lig sayfasındaki "Değerler" sekmesi ligdeki bütün kulüpleri (iki lig varken ikisi birlikte) toplam kadro değerine göre sıralar. Her kulüp için kadro değeri (A takım, PAF, toplam), ilk 11 ortalama MY (otomatik dizilimde, mevkisi dışında oynayana uygunluk cezası düşülerek; bot güçleri ve antrenör adaylarındaki ölçü), A takımın yaş ortalaması (PAF'ın gençleri ortalamayı çarpıtmasın diye yalnızca A takım) ve en değerli oyuncusu (A takım ve PAF içinden) görünür. Herkese açıktır.

**Son transferler ve oyuncu değer sıralaması (kullanıcı isteği, 2026-12-10):**

- **Oyuncu değer sıralaması:** Ligdeki bütün kulüplerin oyuncuları (A takım ve PAF; iki lig varken ikisi birlikte) değerine göre sıralanır. Eşit değerde MY'si yüksek olan, o da eşitse genç olan öndedir. Serbest ve emekli oyuncular listede yoktur. Liste mevkiye ve kulübe göre süzülebilir; sıra numarası her zaman lig genelindeki sıradır. Herkese açıktır.
- **Son transferler:** Bir kulübe geçen her oyuncu listelenir, en yenisi üstte: açık artırmada alınanlar (lig havuzundan, başka kulübün listelediğinden ya da serbest oyunculardan), takaslar, doğrudan satışlar ve kiralıklar. Her satırda oyuncu, nereden nereye geçtiği, bedel ve oyuncunun o andaki değeri (taban fiyatı) görünür. Açık artırmada bedel kazanan tekliftir. Takas ve doğrudan satışta para tek oyunculu ve parayı oyuncuyu alan kulübün ödediği anlaşmada o oyuncunun bedelidir; birden çok oyunculu ya da iki yönlü anlaşmada para bir oyuncuya yazılmaz, anlaşmanın parası ve ödeyen kulüp ayrıca gösterilir. Lige direkt satış, serbest bırakma ve sözleşme bitişi listede yer almaz (oyuncu bir kulübe geçmez); kiralığın sezon sonu dönüşü de ayrı satır değildir. Geçmiş sezonların transferleri de görünür. Liste kulübe göre süzülebilir (o kulübün aldıkları ve verdikleri). Herkese açıktır: açık artırmada kimin teklif verdiği yalnızca artırma bitene kadar gizlidir, biten satışın alıcısı ve bedeli açıktır.
- **Yeri:** İkisi de Lig sayfasındaki "Değerler" sekmesindedir: "Kadrolar" (kulüp kıyası), "Oyuncular" (değer sıralaması) ve "Transferler" (son transferler). Transfer sayfasında "Son transferler" bağlantısı vardır.

**Dostluk maçı (Halit kararı, 2026-12-06):**

- **Teklif:** Menajer, menajeri olan başka bir kulübe maç teklif eder ve başlama saatini seçer. Karşı taraf kabul eder ya da reddeder; gönderen kabul edilene kadar geri çeker. Bot kulüple dostluk maçı yok. Teklif 24 saat geçerli; bir kulübün en çok 3 açık giden teklifi olur.
- **Ne zaman:** Her zaman (sezon içinde ve dışında). Başlama saati en erken 10 dakika, en geç 7 gün sonra; iki kulübün başka bir maçına (resmi ya da dostluk) 2 saatten yakın olamaz.
- **Maç:** Kabul edilince maç takvime girer; teklif eden ev sahibidir. Kayıtlı taktiklerle oynanır, canlı yayını herkes izler, canlı taktik değişikliği yapılır. Sakatlık, derbi ve kavga yok.
- **Etkisi yok, ödülü yok:** Kondisyon düşmez, kart cezası ve sarı kart birikmez, sakat ve cezalı sayaçları ilerlemez; gelir, maaş, gelişim, istatistik, puan tablosu, krallık, iddia, müze, haftanın golü, ödüller, derbi gerginliği, alışma, analist ve haber akışı etkilenmez.
- Sayılar `settings` › `friendly.*` içindedir.

**Bahisli dostluk maçı (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Dostluk maçının kendisi etkisiz kalır; isteyen iki menajer ortaya kişisel jeton koyar.

- **Teklif:** Dostluk maçı teklifine isteğe bağlı bir jeton tutarı eklenir: en az 100, en çok 2000 (`friendly.wagerMin` / `friendly.wagerMax`). Tutar teklif gönderilirken gönderenin, kabul edilirken karşı tarafın jetonundan bloke edilir; jetonu yetmeyen teklif gönderemez ya da kabul edemez. Teklif reddedilir, geri çekilir ya da süresi dolarsa bloke çözülür.
- **Sonuç:** Kazanan iki tarafın jetonunu alır. Berabere biten, iptal edilen ya da oynanamayan maçta herkes kendi jetonunu geri alır. Uzatma ve penaltı yoktur.
- **Sınır:** Bir menajer lig haftasında en çok 2 bahisli dostluk maçı oynar (`friendly.wagersPerWeek`); aynı iki menajer aynı hafta yalnızca bir kez bahisli oynar. Amaç bilerek yenilip jeton aktarmayı sınırlamaktır.
- **Etkisi:** Jeton kulüp kasasından ayrıdır; maçın kulübe, kadroya ve lige etkisi yine yoktur. Bahisli maç haber akışına ve sosyal akışa düşer (tutarıyla). Bu maça iddia oynanmaz.

**Salı Turnuvası (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Hafta ortasında, isteyenlerin katıldığı hızlı bir eleme turnuvası. Lig ve kupadan bağımsızdır.

- **Ne zaman:** Sezon içinde her Salı 21:00 (`tournament.cron`, lig saat dilimi). O gün kupa ya da lig maçı varsa oynanmaz.
- **Katılım:** Menajer Salı 20:00'ye kadar "Katıl" der. 8 ya da daha çok kulüp katılırsa 8, 4–7 kulüp katılırsa 4 kulüple oynanır; 4'ün altında turnuva yapılmaz. Yerden çok istekli varsa en uzun süredir turnuva oynamamış olanlar girer, eşitlikte doğrulanabilir kura (fikstür kurasındaki gibi). Bot kulüp katılmaz.
- **Maçlar:** Tek maçlık eleme, kura doğrulanabilir tohumla çekilir, tarafsız saha. Maçlar 15x hızda yayınlanır (bir maç 2 dakika); turlar arasında 3 dakika ara verilir, turnuva yaklaşık 15 dakikada biter. Berabere biten maç doğrudan penaltılara gider. Kayıtlı taktikle oynanır, canlı taktik değişikliği yapılır.
- **Etkisi yok:** Dostluk maçındaki gibi kondisyon, sakatlık, kart, gelir, gelişim, istatistik, krallık ve derbi gerginliği etkilenmez; iddia oynanmaz.
- **Ödül:** Yalnızca jeton: şampiyona 1500, finalde kaybedene 500 (`tournament.prizeWinner` / `tournament.prizeFinalist`). Şampiyonluk kulüp müzesinde "Salı Turnuvası" sayacı olarak görünür ve haber akışına düşer.
- Sayılar `settings` › `tournament.*` içindedir.

## Oyuncu modeli

Her oyuncunun görünen özellikleri ve üretildiği anda şansla belirlenen üç gizli değeri vardır. Şansın büyük kısmı bu üç değerde devreye girer, sonrası kullanıcının kararlarına bağlıdır.

**Görünen özellikler (1–20):**

- **Teknik:** Pas, şut, dribling, orta, top kontrolü, kafa vuruşu, müdahale.
- **Zihinsel:** Oyun görüşü, pozisyon alma, karar verme, soğukkanlılık, çalışkanlık.
- **Fiziksel:** Hız, kondisyon, güç, çeviklik.
- **Kaleci:** Refleks, pozisyon, top tutma, çıkışlar (yalnızca kalecilerde).

**Arayüzde 100 üzerinden (Hamıbıra kararı, 2026-12-04):** Görünen özellikler oyunda (motor, sunucu, gelişim) 1–20 kalır; ekranda ×5 ile 100 üzerinden gösterilir (14 → 70, 20 → 100). Aynısı hoca özelliklerine ve yetenek avcısının yeteneğine de uygulanır (bunlar tam puandır, ekranda 5'in katı görünür). Oyuncu özellikleri ara puanlıdır (aşağıda); ortalamalar (özellik altıgeni, hoca ortalaması) da ara değer alabilir. Admin düzeltme formu gerçek değeri (1–20) kullanır.

**Ara puanlar (kullanıcı kararı, 2026-12-09):** Oyuncu özellikleri ekranda 5'er değil birer birer artar.

- Özelliğin **tam puanı** 1–20'dir. Gelişimin (ve yaşlanmanın) özellik başına biriktirdiği ilerleme, beşte birlik adımlarla **ara puan** olarak görünür: tam puan + 0 / 0,2 / 0,4 / 0,6 / 0,8. Ekranda 70'lik (14) özellik 71, 72, 73, 74 diye ilerler; ilerleme dolunca tam puan artar (75) ve ara puan baştan başlar. 20'deki özelliğin ara puanı yoktur.
- **Ara puan maçta sayılır:** motorun girdisi ekranda görünen değerdir (ekranda 72 olan özellik maçta 14,4'tür). Girdi özeti ve doğrulama paketi de bu değeri taşır.
- **MY ve potansiyel sınırı tam puanla hesaplanır.** Ara puan MY'yi değiştirmez. Bir özelliğin tam puanı MY'yi potansiyelin üstüne çıkaracaksa artmaz; ara puanı +4'te bekler.
- **Ham ilerleme gizli kalır:** istemciye yalnızca adım (ara puan) gider, adımın içindeki kesir gitmez. Gelişim hızı ekranda eskisinden belirgindir (kabul edildi).
- Gelişim okları ve günlük antrenman raporu da ara puanlıdır ("son 4 haftada +3").
- Yeni üretilen oyuncunun (başlangıç kadrosu, havuz, PAF, bot) her özelliği rastgele bir ara noktadan başlar; yoksa bütün özellikler aynı gün artardı. Kural gelmeden önceki oyuncuların birikmiş ilerlemesi geçişte görünür oldu: tam puanlar ve MY değişmedi, özellikler ekranda 0–4 puan yukarı kaydı (hiçbiri düşmedi).
- Admin düzeltmesi tam puanla yapılır; düzeltilen özelliğin ara puanı sıfırlanır, diğerlerininki kalır.

**Mevcut yetenek (MY):** Özelliklerin mevkiye göre ağırlıklı ortalaması, 1–100 arasında gösterilir. Hangi özelliğin hangi mevkide ne kadar sayıldığı ölçüme dayanır (bkz. Taktik ve maç motoru › MY ağırlıkları).

| Gizli değer            | Ne belirler                      | Dağılım                                                                 |
| ---------------------- | -------------------------------- | ----------------------------------------------------------------------- |
| Potansiyel (PO)        | Oyuncunun çıkabileceği MY tavanı | Çan eğrisi. Ortalama 70, oyuncuların yaklaşık %2'si 85 üstü (wonderkid) |
| Gelişim katsayısı (GK) | Tavana ne kadar hızlı çıktığı    | 0,6 ile 1,4 arası, ortalama 1,0                                         |
| Yaşlanma profili       | Düşüşün kaç yaşında başladığı    | Erken (−2 yaş) %20, normal %60, geç (+2 yaş) %20                        |

PO ve GK birbirinden bağımsız üretilir. **Değişti (Halit kararı, 2026-12-05):** PO ortalaması 60'tan 70'e çıktı; wonderkid payı (85 üstü, ~%2) aynı kalır, bunun için sapma daralır (`generator.potentialSd`; Hamıbıra simülasyonla ayarlar).

**Başlangıç A takımı (Halit kararı, 2026-12-05):** Lig kurulurken (seed), yeni kulüp kurulurken ve lig sıfırlanınca üretilen 20 kişilik A takımında oyuncuların MY ortalaması 65–72 arasıdır (hedef 68; ilk 11 bu durumda ~72 olur) ve hiçbir oyuncunun MY'si 60'ın altında değildir: en zayıflar 59–62 civarındadır. Gençler (18–20 yaş) de bu tabana uyar; yaşa göre düşük MY kuralı başlangıç kadrosunda tabanın altına inemez. Potansiyel her oyuncuda MY'nin üstündedir (gelişebilmesi için). Sayılar `settings` › `generator.squadAverage` (68) ve `generator.squadMinAbility` (60). Bot takımlar kendi güç tablosuna göre üretilir; taban onlara da uygulanır, ancak "çok zayıf" botta (ilk 11 55) taban güce göre aşağı kayar. Sonradan katılan kulübün kadrosu yine ligde oynayan kulüplerin ilk 11 ortalamasına yakındır (bkz. Kulüp kurma).

**Kişilik:** Standart, hırslı, profesyonel, medya düşkünü ve tembel. Kişilik gelişim hızını biraz etkiler (tembel oyuncu antrenmanda daha yavaş gelişir, standart oyuncu etkilenmez) ve yapay zeka spikerin haberlerine malzeme olur. Oyuncuların çoğu standarttır (kullanıcı isteği, 2026-12-07): yeni üretilen oyuncularda standart %60, profesyonel %15, hırslı %10, medya düşkünü %8, tembel %7. Lig o gün oynanırken mevcut oyuncular da bu orana göre, oyuncuya bağlı sabit bir kurayla yeniden dağıtıldı.

**Kişilik maçta (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Kişilik maça da küçük ve yalnızca o maç için geçerli etkilerle yansır. Kişilik oyuncu profilinde herkese açık olduğu için etkiler de açıktır.

- **Hırslı:** Derbide, kupa finalinde ve play-off maçında tüm özelliklerde +0,25 (`engine.personality.ambitiousBigMatch`).
- **Profesyonel:** Günün formu "çok kötü" çıkmaz; çıkarsa "kötü" sayılır.
- **Medya düşkünü:** Basın toplantısının moral etkisi bu oyuncuda iki katıdır (±0,5).
- **Tembel:** Maçta çalışkanlığı 3 puan düşük sayılır (ekranda görünen değer değişmez; motor 0.34.0); 75. dakikadan sonra kondisyonu %15 daha hızlı düşer (`engine.personality.lazyLateDrain`).
- **Standart:** Etkilenmez.
- Etkiler kimliğe değil yalnızca kişiliğe bağlıdır (motor adalet testi geçmelidir). Motor değişince denge testleri yeniden koşar; gol ortalaması ve beraberlik oranı hedef aralıkta kalmalıdır.

**Süre isteyen oyuncu (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Az oynayan iyi oyuncu sesini çıkarır. Gücüne ve gelişimine ek etkisi yoktur; görünür ve konuşulur. ~~Moral~~ **Değişti (kullanıcı isteği, 2026-12-10):** etiket sürdükçe her resmî maçtan sonra morali düşer (bkz. **Oyuncu morali**).

- **Kim:** A takımda, MY'si kulübün ilk 11 ortalamasının üstünde olan, sakat ya da cezalı olmayan ve kulübün son 4 lig maçında toplam 45 dakikadan az oynayan oyuncu (`playingTime.matches` / `playingTime.minMinutes`). Medya düşkünü oyuncuda 3 maç yeter.
- **Ne olur:** Oyuncu "süre istiyor" etiketi alır. Etiket oyuncu profilinde ve kadro ekranında herkese açıktır, takas ekranında öne çıkar. Sosyal akış ve troll bot bunu malzeme yapabilir; menajere mesaj kutusundan haber gider.
- **Ne zaman kalkar:** Oyuncu bir lig maçında en az 45 dakika oynayınca, sakatlanınca ya da kulüpten ayrılınca.
- Az oynamanın gelişime etkisi zaten S (süre) çarpanındadır; bu kural ona bir şey eklemez.

**Görünürlük:**

- **Potansiyel aralık olarak görünür**, ör. "PO: 70–85". Aralığın genişliği antrenörün "oyuncu tanıma" özelliğine bağlıdır: iyi bir hoca ±4'e, kötü bir hoca ±12'ye kadar açar. Aralık gerçek değeri her zaman içerir ama ortalanmaz.
- **Gelişim katsayısı tamamen gizli kalır.** Yerine oyuncu profilinde sezon sezon MY grafiği gösterilir.
- **Yaşlanma profili gizli kalır**, ilk düşüşle kendini belli eder.

## Gelişim, yaşlanma ve büyük anlar

Gelişim her gün sunucuda hesaplanır (bkz. **Günlük gelişim**). Oyuncu potansiyeline yaklaştıkça yavaşlar, potansiyelini hiçbir zaman geçemez.

**Gelişim formülü (bir haftalık gelişim):**

```
ΔMY = B_yaş × GK × A × S × T × M × (PO − MY) / PO + ε
```

- B (yaş tabanı): 16–20 yaş yüksek, 21–24 orta, 25–28 düşük, 29 ve üstü sıfır.
- GK: oyuncunun gizli gelişim katsayısı.
- A (antrenman): Antrenman odak seçimi. Seçilen özellik grubu daha hızlı, diğerleri biraz daha yavaş gelişir.
- S (süre): Son 4 haftada A takımda ya da PAF'ta düzenli oynayan 1,0. Az oynayan 0,8, hiç oynamayan 0,5.
- T (antrenör): Hocanın ilgili antrenman özelliğine göre 0,85 ile 1,15 arası. Hücum antrenmanı teknik özellikleri (müdahale hariç), savunma antrenmanı müdahaleyi, pozisyon almayı ve kalecilik özelliklerini, kondisyoner fiziksel özellikleri çalıştırır; diğer zihinsel özellikler (vizyon, karar verme, soğukkanlılık, çalışkanlık) antrenmana bağlı değildir (T = 1). 21 yaşından küçük oyuncuda çarpan, genç geliştirme çarpanıyla ortalanır (Hamıbıra kararı, 2026-12-08).
- M (maç puanı): Son 4 lig maçındaki puan ortalamasına göre 0,85 ile 1,15 arası (bkz. **Günlük gelişim**).
- ε: Haftalık küçük, çok sınırlı rastgele sapma.

Gelişen puan, antrenman odağına ve mevkiye göre özelliklere dağıtılır.

**Gelişim sayıları (Hamıbıra kararı, 2026-12-01):** Hepsi `settings` › `development.*` ve `training.*` içindedir.

| Değer                    | Sayı                                                                                                        |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| Yaş tabanı B             | 16–20 yaş 0,85; 21–24 yaş 0,5; 25–28 yaş 0,25; 29 ve üstü 0 (haftalık MY, potansiyele uzaklık oranı 1 iken) |
| Düzenli oynama (S = 1,0) | Kulübün son 4 maçındaki dakikaların en az yarısı; daha azı "az oynayan", hiç dakika yoksa "hiç oynamayan"   |
| Kişilik                  | Standart ×1,00; hırslı ×1,08; profesyonel ×1,04; medya düşkünü ×0,97; tembel ×0,90                          |
| Antrenman odağı A        | Seçilen özellik grubu ×1,20, diğerleri ×0,93; "Dengeli"de hepsi ×1 (Halit kararı); ekranda çalışma oranı    |
| Sapma ε                  | Haftada en çok ±0,03 MY; gelişimi eksiye düşürmez                                                           |
| Özelliklere dağıtım      | Mevkinin ana özellikleri tam pay, yan özellikler yarım pay; saha oyuncusu kalecilikte gelişmez              |

Sezonun toplam gelişimi lig haftası sayısı kadar haftalık gelişimdir (22 hafta); günlere bölünerek işlenir. Özellikler tam sayı kalır: küçük kazanımlar gizli bir ilerlemede birikir. Bu sayılarla 17 yaşında MY'si 50, potansiyeli 85 olan ve düzenli oynayan bir oyuncu ortalama olarak şöyle gelişir:

| Gelişim katsayısı | 21 yaş | 25 yaş | 29 yaş |
| ----------------- | ------ | ------ | ------ |
| 0,6 (yavaş)       | 64     | 70     | 72     |
| 1,0 (ortalama)    | 71     | 76     | 78     |
| 1,4 (hızlı)       | 75     | 80     | 82     |

Hiç oynamayan ortalama oyuncu 29 yaşında 70'te kalır.

**Yaşlanma (özellik bazında):**

| Yaş (normal profil) | Fiziksel                                        | Teknik      | Zihinsel    |
| ------------------- | ----------------------------------------------- | ----------- | ----------- |
| 29'a kadar          | Gelişir ya da sabit                             | Gelişir     | Gelişir     |
| 30–32               | Hız ve kondisyon yavaş düşer                    | Sabit       | Yavaş artar |
| 33–35               | Hız, kondisyon ve çeviklik hızlı düşer          | Yavaş düşer | Sabit       |
| 36 ve üstü          | Hızlı düşer, emeklilik ihtimali her sezon artar | Düşer       | Yavaş düşer |

- Erken yaşlanan profil tabloyu 2 yaş öne, geç yaşlanan 2 yaş geriye kaydırır.
- Kaleciler 3 yaş geç yaşlanır.
- Kondisyon düşüşü maç motorunda iki yerde hissedilir: oyuncu maç içinde daha çabuk yorulur ve iki maç arasında daha geç toparlanır.

**Yaşlanma ve emeklilik ayrıntıları (Hamıbıra kararı, 2026-12-02):** Sayılar `settings` › `aging.*`, `retirement.*` ve `squad.*` içindedir.

- **Ne zaman:** Sezonun son maçı bitince sezon kendiliğinden kapanır: emeklilik, yaşlanma ve yaş (herkes bir yaş büyür) bir kez işlenir ve işlem kaydına düşer. Yeni sezonu yine admin başlatır. Kapanan sezonun maçı yeniden oynatılamaz.
- **Düşüş hızı (sezon başına, özellik başına):** "yavaş düşer" 0,5 puan, "düşer" 0,8 puan, "hızlı düşer" 1,2 puan; 30–32 yaştaki "yavaş artar" 0,3 puan. Özellikler tam sayı kaldığı için değişim, gelişimdeki gizli ilerlemede birikir. Kalecinin kalecilik özellikleri teknik özellikler gibi yaşlanır. Örnek: 30 yaşında MY'si 55 olan bir orta saha 33'e kadar yerinde sayar, 36'da 50'ye, 40'ta 35'e iner.
- **Emeklilik olasılığı (tablodaki yaşa göre; profil ve kaleci kaydırması uygulanır):** 36 yaşında %25, 37'de %45, 38'de %65, 39'da %85, 40 ve üstünde %95. Hiçbir zaman kesin değildir; yalnızca 45 yaşına gelen oyuncu mutlaka bırakır.
- **Bir sezon önceden duyuru:** Zar bir sezon önce atılır. Oyuncu son sezonuna girerken "bu sezon sonunda bırakıyorum" diye açıklar; bu herkese açıktır. Menajer yerine adam bulmak için bir sezon kazanır.
- **Emekli olanın yeri, gerçek kulüp:** Boş kalır; doldurmak menajerin işidir (açık artırma, PAF). Güvenlik ağı: sezon başında A takımı 18 kişinin altındaysa önce PAF'ın en iyileri A takıma alınır, yetmezse eksik kadar zayıf oyuncu üretilir (18–20 yaş; gücü lig A takım ortalamasının 12 MY altı).
- **Emekli olanın yeri, bot kulüp:** Bot transfer yapmadığı için yerine aynı mevkide, 19–22 yaşında bir oyuncu üretilir. Gücü, emekli olanın kayıtlardaki en iyi dönemindeki MY'sidir ve potansiyeli bunun en çok 3 üstündedir: bot zamanla ne zayıflar ne güçlenir.
- Emekli olan oyuncunun kaydı silinmez (profil, geçmiş ve ileride müze için durur); hiçbir kulüpte değildir.

**Büyük anlar:** Kritik bir anda belirleyici olan genç bir oyuncunun potansiyeli, belli bir şansla kalıcı olarak artar.

| An                                              | Önem puanı |
| ----------------------------------------------- | ---------- |
| Şampiyonluğu getiren gol ya da kurtarış         | 1,0        |
| 85. dakikadan sonra kazandıran gol              | 0,7        |
| Kendinden çok güçlü rakibe karşı kazandıran gol | 0,6        |
| Hat-trick ya da maçın oyuncusu (puan 9+)        | 0,3        |

```
ihtimal = 0,25 × önem × Y_yaş × (1 + zayıf takım bonusu)
```

- Yaş çarpanı (Y): 18–21 yaş 1,0, 22–23 yaş 0,5, 24 ve üstü 0. 18 yaşından küçükler 18–21 gibi sayılır.
- Zayıf takım bonusu: Takımı rakibinden ne kadar zayıfsa o kadar yüksek (en fazla +0,5; ilk 11 ortalama MY farkı 10 olunca tam, arası doğrusal).
- **Tanımlar (Hamıbıra kararı, 2026-12-08):** _Kazandıran gol_, kazananın rakibin toplam golünden bir fazlasına ulaştığı goldür (3–1'de ikinci gol; kendi kalesine gol kimseye yazılmaz). _85. dakikadan sonra_ 86. dakika ve sonrasıdır. _Çok güçlü rakip_, ilk 11 ortalama MY'si en az 5 yüksek olan rakiptir. _Şampiyonluğu getiren gol_, şampiyonluğun puanca kesinleştiği maçta kazandıran goldür (maç berabere bittiyse takımın son golü); _şampiyonluğu getiren kurtarış_, aynı maçta 75. dakikadan sonra, takım en çok bir farkla öndeyken yapılan ilk kurtarıştır. Bir oyuncu maç başına en çok bir an yaşar (en önemlisi); yeniden oynatılan maçta önceki an geçerli kalır. Bu tanımlarla ligde sezonda ortalama ~0,6 büyük an tetiklenir: bilerek nadirdir.
- Artış: Potansiyele +2 ile +5 arası. Oyuncu başına kariyer boyunca en fazla 2 kez.
- Tetiklenince lig haber akışına "Kariyerinde dönüm noktası" haberi düşer. Artışın miktarı gösterilmez.

## Transfer: açık artırma

Scout ya da başka liglerden oyuncu alımı yoktur (scout ağı yalnızca antrenör ve yetenek avcısı adayı bulur). Transfer dönemlerinde lig, sayısı önceden belirlenen oyuncuyu havuza çıkarır ve herkes aynı havuzdan, aynı kurallarla teklif verir. Temel kural: verilen teklif kadar para bütçeden bloke edilir. Geçilen teklifin parası anında serbest kalır.

| Kural               | Başlangıç değeri                                                                        |
| ------------------- | --------------------------------------------------------------------------------------- |
| Havuz büyüklüğü     | Yaz 30 oyuncu, kış 12 oyuncu (lig yöneticisi belirler)                                  |
| Havuzun içeriği     | Lig üretir. Mevki ve yaş dağılımı dengeli, birkaç yüksek potansiyelli genç dahil        |
| Açık artırma süresi | Dönem 3 gün; oyuncular 12 saatte bir dalgalar halinde çıkar, her dalga 12 saat sürer    |
| Taban fiyat         | MY ve yaşa göre otomatik                                                                |
| Minimum artış       | Mevcut teklifin %5'i                                                                    |
| Son dakika koruması | Son 10 dakikada teklif gelirse süre 10 dakika uzar                                      |
| Bloke               | Teklif anında tutar kullanılabilir bütçeden düşer. Teklifin geçilirse anında geri gelir |
| Kadro sınırı        | Kadro + kazanılan oyuncular 25'i geçemez. Teklif verirken de kontrol edilir             |
| Maaş                | Oyuncunun maaşı da teklifle birlikte maaş tavanına karşı kontrol edilir                 |

**Havuzdaki olgun oyuncuların gücü (Halit kararı, 2026-12-07):** Havuzdaki 22 yaş ve üstü oyuncuların gücü (MY) lig A takım ortalaması çevresindedir ve ortalamadan **en çok 5** uzaklaşır (ör. lig ortalaması 68,6 ise 63,6–73,6 arası; çoğu ±3 içinde). Gençler, yüksek potansiyelli gençler ve istisna yıldızlar aşağıdaki kurallarla belirlenir. Sayılar `settings` › `auction.pool` (`abilitySpread` 5, `abilitySd` 2,5) içindedir. Kural yeni üretilen havuzlarda geçerlidir; açık dönemin önceden üretilmiş oyuncuları değişmez.

**Havuzdaki gençler ve istisna yıldızlar (Halit kararı, 2026-12-07):** Havuzdaki 17–21 yaş gençlerin gücü (MY) yaşa göre lig ortalamasının altındadır: 17 yaşında yaklaşık 12, 21 yaşında yaklaşık 4 puan altında (arası kademeli); hiçbiri ortalamanın 2 altını geçmez. Aradaki fark potansiyel payına eklenir, yani gençler yatırım olarak alınır. İstisna olarak her transfer döneminde (yaz ve kış; dönem başına, dalga başına değil) **1–2 yıldız genç** çıkar: 17–19 yaşında, gücü lig ortalamasının 2–6 üstünde, potansiyeli 88–95. Havuzun oyuncu sayısı değişmez; yıldızlar birkaç oyuncunun yerine geçer. Sayılar `settings` › `auction.poolYoungGap` ve `auction.poolWonderkids` içindedir.

**Teklif ekranında görünenler:** Oyuncunun görünen özellikleri, yaşı, MY'si, kendi antrenörünüzün verdiği potansiyel aralığı, en yüksek teklif ve kalan süre. Teklifi kimin verdiği açık artırma bitene kadar gizli kalır.

**Oyuncu satma ve bırakma:**

- Kullanıcı kendi oyuncusunu havuza koyabilir. Satış bedelinin %85'i kulübe, %15'i lig ortak fonuna gider.
- Oyuncu lige de direkt satılabilir: taban fiyatın %75'i hemen bütçeye girer (aşağıda, Lige direkt satış).
- Kulüpler arasında takas ve doğrudan satış da vardır (aşağıda); bunun dışında her el değiştirme açık artırmadan geçer.
- İstenmeyen oyuncu serbest bırakılabilir. Kalan sözleşmesinin yarısı tazminat olarak ödenir.
- Ligin havuza çıkardığı ve teklif almayan oyuncular dönem sonunda ligden silinir.

**Takas ve doğrudan satış (Halit kararı, 2026-12-04):** Menajer başka bir menajerin kulübüne teklif gönderir. Teklifte verilecek oyuncular, istenen oyuncular ve isteğe bağlı para (iki yönden birinde) bulunur; en az bir oyuncu el değiştirmelidir. Böylece doğrudan satış ("oyuncunu şu paraya al") ve paralı takas ("benim iki oyuncum + 2 M € senin yıldızına") aynı tekliftir.

- **Ne zaman:** Yalnızca transfer dönemi açıkken gönderilir ve kabul edilir. Dönem kapanınca açık teklifler düşer.
- **Onay:** Yalnızca karşı taraf; kabul edince takas hemen gerçekleşir. Karşı taraf reddedebilir; gönderen, kabul edilene kadar geri çekebilir. Bot kulüplerle takas yoktur.
- **Adalet sınırı:** Her tarafın değeri, verdiği oyuncuların taban fiyatı toplamı ile verdiği paradır. Küçük değer büyüğün en az %70'i olmalıdır (fark en çok %30); değilse teklif gönderilemez.
- **Para:** Kesinti yoktur, tutar olduğu gibi karşı tarafa geçer. Gönderenin kullanılabilir bütçesi kabul anında yetmelidir.
- **Kadro ve maaş:** Takastan sonra iki kulübün A takımı da 18–25 kişi arasında kalmalı, maaş toplamı tavanı geçmemelidir. Oyuncu sözleşmesiyle (maaşı ve kalan süresiyle) geçer. Havuza konmuş oyuncu takasa konamaz. Bir oyuncu birden çok açık teklifte olabilir; biri kabul edilince oyuncunun diğer teklifleri düşer.
- **Görünürlük:** Teklifi yalnızca iki kulübün menajeri görür. Gerçekleşen takas haber akışına düşer.
- **Süre ve sınırlar (Hamıbıra kararı, 2026-12-05):** Teklif 24 saat geçerlidir (dönem daha önce kapanırsa o an düşer). Bir kulüp aynı anda en çok 5 açık giden teklif tutabilir. Bir tarafta en çok 7 oyuncu olabilir. Sayılar `settings` › `trade.*` içindedir (`trade.ttlHours` = 24, `trade.maxOpen` = 5, `trade.maxValueGap` = 0,3).
- **Ayrıntılar (Hamıbıra kararı, 2026-12-05):**
  - Yalnızca A takım oyuncuları takasa konur ve karşı kulübün A takımına geçer; PAF oyuncusu takasa konmaz.
  - Gönderen, kendi tarafı için kadro, maaş tavanı ve bütçe denetiminden teklifi gönderirken de geçer; karşı taraf kabul anında denetlenir.
  - Kadro sayılırken havuza konmuş oyuncular gitmiş, açık artırmada önde olunan oyuncular gelmiş sayılır; maaş toplamına önde olunan tekliflerin maaşları da eklenir. Zaten sınırın dışındaki kulüp durumunu kötüleştirmeyen takası yapabilir.
  - Teklifteki oyuncuların maaşı ve kalan sözleşmesi iki tarafa da görünür. Teklif hazırlarken karşı kulübün oyuncularının maaşları görünmez.
  - Para finansta transfer alımı / satışı olarak yazılır.
  - Gerçekleşen takas haber akışına manşet olarak düşer (kulüpler, oyuncular ve para).
  - Oyuncularından biri başka yolla kulübünden ayrılan teklif düşer. Admin transfer dönemini erken kapatırsa dönem kapanmış sayılır ve açık teklifler düşer.

**Satış, serbest bırakma ve sözleşme ayrıntıları (Hamıbıra kararı, 2026-12-02):**

- **Havuza koyma:** Kulüp oyuncusunu dönem açılmadan önce ve dönem açıkken, bitişe 12 saat kalana kadar havuza koyabilir. Taban fiyat ligin oyuncularıyla aynı formülle belirlenir; satıcı fiyat belirlemez. Oyuncu satılana kadar kulübünde kalır ve oynar. **Teklif almazsa kulübünde kalır** (silinme kuralı yalnızca ligin çıkardığı oyuncular içindir). A takım, havuza konanlar düşüldükten sonra en az 18 kişi kalmalıdır.
- **Lige direkt satış (Hamıbıra kararı, 2026-12-05; kullanıcı isteği):** Menajer A takım oyuncusunu transfer dönemini beklemeden, istediği an lige satar. Fiyat oyuncunun güncel taban fiyatının %75'idir; kesinti yoktur, para hemen bütçeye girer (finansta oyuncu satışı). Açık artırmada teklifsiz kalıp taban fiyata satılmak bile %85 getirdiği için havuza koymak yine daha kârlıdır; direkt satış acil para ya da istenmeyen oyuncu içindir. Oyuncu serbest kalır ve sıradaki transfer döneminde havuza çıkar; başka kulüp alırsa eski kulübü bir şey almaz. Havuza konmuş oyuncu satılamaz; A takım satıştan sonra en az 18 kişi kalmalıdır (havuzdakiler gitmiş sayılır). Oyuncunun açık takas teklifleri düşer. Yalnızca A takım oyuncusu satılır: PAF oyuncusu önce A takıma alınır (Hamıbıra seçimi; altyapıdan bedava gelen gençlerin hemen paraya çevrilmesin diye). Dolgu genç 21 yaşını geçmeden lige satılamaz (bkz. PAF takım ve altyapı › Dolgu genç). Oran `settings` › `economy.quickSaleRate` (0,75).
- **Sözleşme yenileme:** Menajer, sözleşmesinin son sezonundaki oyuncuyu o sezonun son maçı bitene kadar tek tuşla yeniler; maaş oyuncunun güncel MY'sine ve yaşına göre yeniden hesaplanır. Bot kulüpler kendiliğinden yeniler. Yenilenmeyen oyuncu sezon sonunda serbest kalır ve yaz havuzuna düşer; eski kulübü para almaz.
- **Sezon sonu sıralama ödülü (Halit kararı, 2026-12-07):** Ligi ilk 3'te bitiren kulüpler sezon kapanırken ödül alır: **1. 5 M €, 2. 3 M €, 3. 1 M €.** İki lig varsa her ligin ilk 3'ü alır; 1. Lig'de ödül Süper Lig'in %60'ıdır (3 M / 1,8 M / 600 bin €). Sıra play-off'tan önceki lig tablosudur. Ödül bir kez yatar, finansta performans geliri olarak görünür; iptal edilen sezonda ödül yoktur. Tutarlar `settings` › `economy.leaguePrize`.

**Transfer dönemleri ve ekonomi sayıları (Hamıbıra kararı, 2026-12-02):** Sayılar `settings` › `auction.*`, `economy.*` ve `contract.*` içindedir. **Değişti (Halit kararı, 2026-12-05):** Taban fiyatın MY tabanı 50'den 64'e çıktı: oyuncular ~14 MY güçlendiği için fiyat ve maaşlar bugünkü seviyede kalır, bütçeler değişmez. **Değişti (Hamıbıra kararı, 2026-12-09):** Taban 64'ten 62'ye indi. MY ağırlıkları maçtaki etkiye göre yenilenince (motor 0.35.0) kayıtlı oyuncuların MY'si ortalama 2,4 düştü (merkez orta sahada ~6, bek ve kanat orta sahada ~4,5; kaleci, stoper ve forvette değişmedi) ve kadro değeri %12 azaldı. 62 ile kadro değeri ve yeni sözleşmelerin maaşı eski seviyeye döner (ölçüm, 72 başlangıç kadrosu, kulüp başına: kadro değeri 6,39 M € → 5,60 M € → 6,29 M €; maaş toplamı maaş tavanının %32'si → %28'i → %31'i). Kayıtlı maaşlar ve bütçeler değişmez. Yeni üretilen oyuncunun MY'si kaymaz (üretim hedef MY'ye göre yapılır): havuzdan ve altyapıdan gelen oyuncular ile sıfırdan kurulan lig 64'e göre %12 pahalıdır (başlangıç kadrosu 6,38 M € → 7,18 M €, maaş toplamı tavanın %32'si → %36'sı).

- **Dönemler belirli ve takvime bağlıdır;** admin ayrıca başlatmaz. Sezon başlatılırken iki dönem takvime yazılır: **yaz dönemi** ilk maçtan 7 gün önce açılır (sezon daha geç başlatıldıysa hemen), **kış dönemi** ilk yarının son maçından 15 saat sonra (22:00 maçında ertesi gün 13:00). İkisi de 3 gün sürer; saati gelince lig havuzu dalgalar halinde kendiliğinden çıkar (aşağıda).
- **Dalgalı havuz (Halit kararı, 2026-12-04):** Dönem 72 saat sürer ve 12 saatte bir yeni bir **dalga** açılır (toplam 6 dalga). Ligin havuza çıkaracağı oyuncular dalgalara bölünür. **Her dalgada her mevkiden en az 4 oyuncu** (kışta en az 2) bulunur (Halit kararı, 2026-12-04): 12 mevkiyle yazın dalga başına en az 48, dönem boyunca 288; kışın dalga başına en az 24, dönem boyunca 144 oyuncu. Kulübün havuza koyduğu oyuncular bu sayıya eklenir, ligin oyuncularının yerini tutmaz; her dalganın açık artırması 12 saat sürer, son dakika koruması aynıdır. Kulübün havuza koyduğu oyuncu, konduktan sonra açılan ilk dalgaya girer; son dalga açıldıktan sonra havuza oyuncu konmaz. Genç yetenek avcıları ilk dalgayla çıkar. Hangi oyuncunun hangi dalgada çıkacağı önceden görünmez. Sayılar `settings` › `auction.windowHours` (72), `auction.waveHours` (12) ve mevki başına en az oyuncu sayısı (yaz 4, kış 2) içindedir.
- **Admin aç/kapat (Halit kararı, 2026-12-04):** Dönemler takvime göre kendiliğinden açılır; admin ayrıca bir dönemi **erken açabilir** (dalgalar o andan başlar, takvimdeki dönem bunun yerine geçer) ya da **erken kapatabilir** (yeni dalga açılmaz; açık dalgaların açık artırmaları süresini doldurur, çıkmamış oyuncular çıkmaz). Takvimde dönem yokken de admin bir dönem açabilir. Her açma ve kapatma gerekçeyle işlem kaydına düşer.
- **Devre arası:** İkinci yarının ilk maçı, ilk yarının son maçından en az 4 gün sonradır (gerekirse bir maç günü atlanır); kış dönemi bu boşlukta biter.
- **Sözleşmesi biten oyuncu:** Kulüp, oyuncunun güncel maaşıyla sözleşmeyi yenileyebilir (maaş tavanı izin veriyorsa). Yenilemezse oyuncu yaz havuzuna düşer.
- **Sonradan katılan kulübün açılış bütçesi (Hamıbıra kararı, 2026-12-03):** İlk sezonda her kulüp 14 M € alır. Lige sonradan katılan kulüp (yeni kurulan ya da admin'in eklediği bot), katıldığı sezon başında menajerli kulüplerin o anki ortalama bütçesini alır (en az 14 M €). Böylece birkaç sezon sonra gelen biri, yıllardır biriken bütçelerin karşısında elinde 14 M € ile kalmaz. Ortalamanın katı `settings` › `economy.lateOpeningBudgetFactor` (başlangıçta 1).

| Sayı             | Başlangıç değeri                                                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Açılış bütçesi   | 14 M €                                                                                                                                                                                                                                                             |
| Lig ortak geliri | Kulüp başına sezonda 6 M €                                                                                                                                                                                                                                         |
| Maaş tavanı      | Ortak gelirin %60'ı (3,6 M €), herkes için aynı                                                                                                                                                                                                                    |
| Performans primi | Galibiyet 150 bin €, beraberlik 50 bin €                                                                                                                                                                                                                           |
| Taban fiyat      | 250 bin € × 1,06^(MY − 62) × yaş çarpanı (21 yaşa kadar 1,3; 27'ye kadar 1; 30'a kadar 0,8; sonrası 0,5)                                                                                                                                                           |
| Sezonluk maaş    | Taban fiyatın %18'i                                                                                                                                                                                                                                                |
| Sözleşme süresi  | 23 yaşa kadar 3 sezon, 29'a kadar 2, sonrası 1. Başlangıç kadrolarında (ilk sezon, lig sıfırlanınca) bu sürenin bir eksiği, kendisi ya da bir fazlası (1–3), oyuncuya göre karışık; böylece bütün kadronun sözleşmesi aynı sezon bitmez (Halit kararı, 2026-12-06) |

## PAF takım ve altyapı

Her kulübün 21 yaş ve altı oyunculardan oluşan, en fazla 15 kişilik bir PAF takımı vardır. Amaç gençlere süre vermektir.

- **PAF ligi:** 12 PAF takımı A takım maçlarıyla aynı gün kendi aralarında oynar. Ayrıntılı simülasyon yapılmaz; skor, gol atanlar ve oyuncu dakikaları hesaplanır. PAF taktiğini kullanıcı belirlemez, ilk 11'i ve yedekleri seçmesi yeter.
- **Başlangıç kadrosu (Hamıbıra kararı, 2026-12-02):** Lig başlarken (ve lige sonradan katılan kulübün ilk sezonunda) her kulübe 16–20 yaşında 12 kişilik bir PAF kadrosu üretilir. Bir kez yapılır. Ortalama potansiyel 68'dir (Halit kararı, 2026-12-05; önce 58), wonderkid ihtimali %3.
- **Yeni gençler:** Sonraki her sezon başında PAF'a 16–17 yaşında yeni gençler gelir. Önce **avcının gençleri** gelir: 3–6 genç; **sayı altyapı tesisinin seviyesine, kalite genç yetenek avcısına bağlıdır** (Hamıbıra kararı, 2026-12-02; aşağıdaki tablolar). Sonra kadro hâlâ eksikse **dolgu gençlerle 15 kişiye tamamlanır** (Hamıbıra isteği, 2026-12-09; aşağıda, Dolgu genç). PAF en fazla 15 kişidir: dolgu olmayan oyunculardan yer kalmadıysa avcının genci de gelmez.
- **Yukarı alma:** Genç istendiği zaman A takıma alınabilir ve geri gönderilebilir (21 yaş sınırı içinde, haftada bir değişiklik).
- **21 yaş sınırı:** Sezon sonunda 21'i geçen PAF oyuncusu ya A takıma alınır, ya havuza konur ya da serbest kalır. Karar sezon içinde önceden verilebilir; verilmezse A takımda yer varsa oraya, yoksa havuza (Halit kararı, 2026-12-01). Havuza konan genç kulübü adına transfer havuzunda açık artırmaya çıkar, bedeli kulübe yatar; teklif gelmezse ligden ayrılır. Bot kulüp 21'i geçen genci A takımda yer varsa ve kadrosunun en zayıfından iyiyse alır, değilse genç ligden ayrılır (havuzu doldurmasın diye havuza konmaz) (Hamıbıra kararı, 2026-12-08).
- **Maaş (Hamıbıra kararı, 2026-12-08):** PAF oyuncusuna maaş ödenmez; A takıma alınınca sözleşme imzalanır ve maaşı başlar. Yeni gençlerin potansiyeli ortalamanın çevresinde yayılır (standart sapma 7).
- **Serbest bırakma (kullanıcı isteği, 2026-12-11; ayrıntılar Hamıbıra seçimi):** Menajer PAF oyuncusunu istediği an serbest bırakabilir; A takım oyuncusundaki gibi onaylanır ve geri alınamaz. PAF oyuncusunun sözleşmesi ve maaşı olmadığı için tazminat ödenmez; A takımdan PAF'a gönderilmiş, sözleşmesi süren oyuncu için A takımdaki kural geçerlidir (kalan sözleşmenin yarısı). Oyuncu PAF maç kadrosundan çıkar (yerine ilk yedek geçer), serbest kalır ve sıradaki transfer döneminin havuzuna düşer; yani 21 yaş kararındaki "serbest" ile aynıdır, yalnızca sezon sonunu beklemez. Dolgu genç havuza düşmez, ligden ayrılır. Havuza konmuş ya da kiralık oyuncu bırakılamaz. PAF için en az kişi sınırı yoktur: 11 kişi çıkaramayan PAF takımı eksik oynar.
- **A takım maçlarında yedek:** PAF oyuncusu A takımın maç kadrosuna yazılabilir. O hafta PAF maçında oynayamaz.

| Altyapı seviyesi | Avcının getirdiği genç / sezon |
| ---------------- | ------------------------------ |
| 1                | 3                              |
| 2                | 4                              |
| 3                | 4                              |
| 4                | 5                              |
| 5                | 6                              |

**Genç yetenek avcısı (Hamıbıra kararı, 2026-12-02):** Kulüp, altyapısına genç bulan bir yetenek avcısı tutar. Avcı antrenör gibi **doğrudan anlaşmayla** tutulur (Halit kararı, 2026-12-04; açık artırma kalktı): kulübe her hafta kendine özel bir avcı aday listesi gelir, menajer beğendiğini sabit maaş ve imza ücretiyle tek tuşla imzalar, sözleşmesi 1–3 sezondur. Kurallar antrenörünkiyle aynıdır (bkz. Antrenör › Doğrudan anlaşma ve antrenör scout'u): adayların yeteneği kulübün ilk 11 gücüne göre belirlenir, scout ağı tesisinin seviyesi aday sayısını ve kalitesini artırır, haftada en fazla bir avcı imzalanır, yenisi gelince eskisi kovma kuralıyla gider. Tek bir yeteneği vardır (1–20) ve maaşı yeteneğine göre değişir. **Sayılar (Hamıbıra kararı, 2026-12-08):** sezonluk maaş 100 bin € × 1,12^(yetenek − 10) (yetenek 1 → ~36 bin €, 10 → 100 bin €, 20 → ~310 bin €), imza ücreti maaşın 2,5 katı. Avcı gelişmez, yalnızca yaşlanır; 70 yaşına gelince sezon sonunda emekli olur. Yeni gençlerin ortalama potansiyelini ve wonderkid ihtimalini avcının yeteneği belirler; avcısı olmayan kulübe (ve bot kulüplere) gençler yine gelir ama en zayıf seviyede.

| Avcının yeteneği | Ortalama potansiyel | Wonderkid (PO 85+) ihtimali / genç | Hazır genç ihtimali / genç |
| ---------------- | ------------------- | ---------------------------------- | -------------------------- |
| Avcı yok ya da 1 | 62                  | %1                                 | %10                        |
| 10–11            | 68–69               | %3                                 | %17–18                     |
| 20               | 75                  | %5                                 | %25                        |

Arası doğrusaldır. **Değişti (Halit kararı, 2026-12-05):** Ortalama potansiyeller 10 yükseldi (önce 52 / 58–59 / 65); wonderkid ihtimalleri aynı. Sayılar `settings` › `youth.intakeCount`, `youth.intakeQuality` içindedir.

**Hazır genç (kullanıcı isteği, 2026-12-05; sayılar Hamıbıra kararı):** Gençlerin çoğu yaşına göre ham gelir (16–17 yaşında MY potansiyelin ~%55–60'ı). Her yeni genç bir ihtimalle **hazır genç** gelir: yaşıtlarından erken gelişmiştir, MY'si potansiyelinin ~%73–86'sıdır (potansiyeli 70 olan 16 yaşındaki genç ~40 yerine ~51–60 MY ile gelir). Potansiyeli değişmez; yani hazır genç hemen işe yarar ama gelişecek yeri daha azdır. İhtimal avcının yeteneğine bağlıdır (tablodaki son sütun; avcısı olmayan kulüpte ve başlangıç PAF kadrosunda %10). Kimin hazır genç olduğu ayrıca yazılmaz; MY'sinden anlaşılır. Sayılar `settings` › `youth.readyChance`, `youth.readyMaturity`.

**Dolgu genç (Hamıbıra isteği, 2026-12-09: "eksiği fullesin, 3 tane avcı potansiyelinde getirsin"; sayılar öneri, `TODO(design)`):** Sezonluk alımda avcının gençleri geldikten sonra kadro hâlâ 15'in altındaysa eksik **dolgu gençlerle** tamamlanır; böylece PAF her sezon tam kadroyla başlar. Önceki kuralda yalnızca avcının 3–6 genci geliyor, A takıma alınan ve 21'i geçen gençlerin yeri boş kalıyordu.

- **Kalite:** Dolgu gençler avcının bulduğu gençler değildir, daha zayıf gelir: ortalama potansiyel 55 (en zayıf avcı seviyesi 62'nin bir yayılım altı), wonderkid ve hazır genç ihtimali yok. Yaşları ve potansiyel yayılımı öbür gençlerle aynıdır (16–17 yaş, standart sapma 7). Böylece altyapı seviyesi (avcının kaç genç getirdiği) ve avcının yeteneği değerini korur.
- **Avcının gencine yer kaplamaz:** Sonraki alımda kadro doluysa avcının gençlerine yer açmak için PAF'taki **en zayıf dolgu gençler** (görünen MY'ye göre) ligden ayrılır. Menajer tutmak istediği dolgu genci alımdan önce A takıma alarak korur.
- **Lige satılamaz, havuza girmez:** Dolgu genç 21 yaşını geçene kadar lige direkt satılamaz (A takıma alınsa bile) ve serbest bırakılınca transfer havuzuna düşmez, ligden ayrılır. Yoksa PAF'ını her sezon boşaltıp satan kulüp her sezon bedava para kazanır (ölçüm: dolgu genç ortalama 31 MY ile gelir, lige satış değeri ~45 bin €; sezonda 12 gence kadar, ~500 bin €), havuz da dolgu gençlerle dolardı. Başka menajere takasla ya da doğrudan satışla verilebilir, kiralanabilir, A takımda oynatılabilir; 21 yaş kuralı öbür gençlerle aynıdır (A takım, havuz ya da serbest), 21'i geçince kilit kalkar.
- **Ekranda:** PAF kadrosunda dolgu genç işaretlidir; avcı kartı avcının kaç genç getireceğini ve bugünkü kadroya göre kaç dolgu gencin geleceğini ayrı yazar.
- Başlangıç PAF kadrosu (12 kişi) değişmedi; dolgu ilk sezonluk alımda başlar. Bot kulüpler de aynı kuralla dolar. Sayılar `settings` › `youth.fill` (`size` 15, `averagePotential` 55, `wonderkidChance` 0, `readyChance` 0); `size` 0 dolguyu kapatır.

**Kiralık oyuncu (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Süre bulamayan genç bir sezonluğuna başka bir kulübe kiralanır. **Değişti:** Önceki plan kiralamanın açık artırmadan geçmesiydi; takas ve doğrudan satış geldiği için kiralama da iki menajerin doğrudan anlaşmasıyla yapılır.

- **Kim:** 23 yaş ve altı (`loanPlayer.maxAge`) A takım ya da PAF oyuncusu. Kiralanan oyuncu karşı kulübün A takımına gider.
- **Teklif:** Takas ekranından "Kiralık" olarak gönderilir; isteğe bağlı kiralama bedeli eklenir (kesinti yok). Yalnızca transfer dönemi açıkken; takastaki onay, süre ve açık teklif sınırları geçerlidir. Bot kulüple kiralama yoktur.
- **Süre:** Sezon sonuna kadar. Oyuncu sezon sonunda (yaşlanma ve sözleşme işlemlerinden önce) kendi kulübüne döner; erken geri çağırma yoktur. Sözleşmesi o sezon bitiyorsa kiralanamaz.
- **Maaş ve kadro:** Maaşı kiralayan kulüp öder; oyuncu kiralayanın kadro sınırına (25) ve maaş tavanına sayılır, sahibininkine sayılmaz. Bir kulüp aynı anda en çok 2 oyuncu kiralar ve en çok 2 oyuncu kiraya verir (`loanPlayer.maxIn` / `loanPlayer.maxOut`).
- **Kısıtlar:** Kiralık oyuncu kendi kulübüne karşı (lig ve kupa) oynayamaz; satılamaz, takasa ve havuza konamaz, serbest bırakılamaz.
- **Gelişim:** Kiralayan kulübün antrenörü, antrenman odağı ve oynadığı süreyle gelişir. İstatistikleri ve ödülleri oyuncunundur; müzede oynadığı kulübün hanesine yazılır.
- Kredi (bkz. Stadyum ve ekonomi › Kredi) ayrı bir şeydir; kodda karışmaması için ayar öneki `loanPlayer.*`.

## Antrenör

Taktik kararı kullanıcıdadır. Antrenör kiralanan bir personeldir. Her hocanın 6 özelliği vardır (1–20). Hocalar 2 güçlü ve 1 zayıf yönle üretilir.

**Ad (Hamıbıra kararı, 2026-12-02):** Bu kişiye oyunda **antrenör** denir (günlük dilde "hoca"). Taktiği kullanıcı kurduğu için "teknik direktör" adı kullanılmaz: antrenör antrenmanı, kondisyonu, gençleri ve oyuncu tanımayı yürütür; taktiğe yalnızca takımın yeni düzene alışma süresiyle dokunur.

| Özellik            | Neyi etkiler                                           |
| ------------------ | ------------------------------------------------------ |
| Taktik bilgisi     | Yeni taktiğe ne kadar hızlı alışıldığı (taktik uyumu)  |
| Hücum antrenmanı   | Teknik özelliklerin gelişim hızı (T çarpanı)           |
| Savunma antrenmanı | Müdahale, pozisyon alma ve kaleci gelişimi             |
| Kondisyoner        | Fiziksel gelişim, maç arası toparlanma, sakatlık riski |
| Genç geliştirme    | 21 yaş altı oyuncuların gelişim hızı                   |
| Oyuncu tanıma      | Potansiyel aralığının ne kadar dar göründüğü           |

**Örnek tipler:** Taktik dehası (taktik bilgisi ve hücum yüksek, genç geliştirme zayıf), Genç dostu (genç geliştirme ve oyuncu tanıma yüksek, taktik bilgisi zayıf), Disiplinci (savunma ve kondisyoner yüksek, hücum zayıf).

**Genel seviye ve maaş (Hamıbıra kararı, 2026-12-02):** Antrenörlerin yalnızca güçlü ve zayıf yönleri değil, genel yetenekleri de birbirinden farklıdır: çoğu orta seviyededir, birkaçı çok iyi, birkaçı zayıftır. İyi bir antrenörün zayıf yönü bile vasat bir antrenörün ortalamasına yakındır. Maaş ve havuzdaki taban fiyat altı özelliğin ortalamasına göre belirlenir: yetenekli antrenör pahalıdır. Sayılar `settings` › `coach.generator`, `coach.salary`, `coach.basePriceMultiple` içindedir.

**Sayılar (Hamıbıra kararı, 2026-12-08):**

- **Üretim:** 2 güçlü yön 14–19, 1 zayıf yön 2–6, diğer 3 özellik 8–13; bütün aralıklar antrenörün genel seviyesi kadar (±3) kayar. Yaş 35–66.
- **Maaş ve imza ücreti:** sezonluk maaş 180 bin € × 1,15^(özellik ortalaması − 10) (~130–410 bin €, ortanca ~230 bin €); imza ücreti maaşın 2,5 katı.
- **Maaş tavanı:** antrenör imzalanırken oyuncu maaşları ile antrenörün maaşı toplamı tavanı aşamaz; imzadan sonra antrenör maaşı oyuncu maaş toplamına (açık artırma, sözleşme ve takas kontrolleri) sayılmaz. Avcı ve analist için de aynısı geçerlidir.
- **Sözleşme yenilenmez:** süresi biten antrenör sezon sonunda tazminatsız ayrılır ve serbest kalır (başka kulüplerin aday listesine çıkabilir); kulüp aday listesinden yenisini imzalar.
- **Kondisyoner:** özelliği 20 olan antrenör maçlar arası toparlanmayı %20 hızlandırır (Halit kararı 2026-12-16; önce %10) ve sakatlık riskini %15 azaltır; 1 olan aynı oranlarda kötüleştirir, arası doğrusaldır.
- **Taktik uyumu:** hiç oynanmamış formasyonun ilk maçında verim en çok %6 düşer (son 10 maça bakılır); takım, taktik bilgisi 20 olan antrenörle 1, 1 olanla 5, antrenörsüz 4 maçta alışır.
- **Antrenörün gelişimi:** ligi ilk 3 sırada bitiren kulübün antrenörüne sezon sonunda taktik bilgisi +1; sezon dakikalarının en az %20'si genç oyunculardaysa genç geliştirme +1. 60 yaşından sonra her sezon rastgele bir özelliği 1 düşer; 70 yaşında emekli olur. Antrenörü emekli olan kulüp ertesi haftanın aday listesinden yenisini imzalayabilir.

**Kiralama:** ~~Hocalar sezon öncesinde oyuncularla aynı açık artırma sistemiyle (bloke kuralı dahil) havuza çıkar. Havuzda kullanıcı sayısından 4 fazla hoca olur.~~ Antrenör açık artırması kaldırıldı (aşağıda). Sözleşmeler 1–3 sezon sürer, erken kovmak kalan maaşın yarısına mal olur.

**Doğrudan anlaşma ve antrenör scout'u (Halit kararı, 2026-12-04):** Antrenör için açık artırma yoktur. Her kulübün scout'u her hafta o kulübe özel bir **aday listesi** getirir; menajer listeden beğendiğiyle doğrudan anlaşır.

- **Benzer güç:** Adayların genel seviyesi kulübün **ilk 11 ortalama MY**'sine göre belirlenir: güçlü takıma iyi, zayıf takıma vasat adaylar gelir. Her aday yine 2 güçlü ve 1 zayıf yönle üretilir; aynı güçteki iki kulübün listesi farklıdır (şans).
- **Haftalık yenileme:** Liste haftada bir, haftanın son maç günü işinden sonra yenilenir. İmzalanmayan adaylar listeyle birlikte gider. Liste kulübe özeldir: başka kulüp bu adayları görmez ve kapamaz.
- **Anlaşma:** Her adayın sabit bir **maaşı** ve tek seferlik bir **imza ücreti** vardır. Maaş mevcut formülle (`coach.salary`) hesaplanır; imza ücreti, açık artırmadaki taban fiyatın yerini alır (`coach.basePriceMultiple`). Menajer sözleşme süresini (1–3 sezon) seçer ve tek tuşla imzalar; imza ücreti bütçeden hemen düşer, maaş maaş tavanına karşı kontrol edilir.
- **Antrenör değiştirme:** Antrenörü olan kulüp de listeden imzalayabilir. Yeni antrenör imzalanınca eski antrenör mevcut kovma kuralıyla (kalan maaşın yarısı) gönderilir. Haftada en fazla bir antrenör imzalanır.
- **Scout ağı:** Listenin uzunluğunu ve kalitesini kulübün **scout ağı** tesisi belirler (bkz. Stadyum ve ekonomi). Seviye yükseldikçe daha çok aday gelir ve adayların seviyesi ilk 11 gücünün biraz üstüne kayar.
- **Herkese açık bilgiler değişmez:** Bir kulübün antrenörünün adı, yaşı ve özellikleri herkese açık; maaş, imza ücreti ve aday listesi yalnızca sahibine görünür.
- **Bot kulüpler** antrenörünü kendiliğinden tutar; ayrıntısı sunucuda belirlenir.
- Genç yetenek avcısı da aynı yolla tutulur (bkz. PAF takım ve altyapı › Genç yetenek avcısı); antrenör ve avcı listeleri ayrıdır.

Sayılar `settings` › `coach.shortlist` içindedir. İlk 11 MY'den aday genel seviyesine geçiş ve seviyelerin etkisi önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09); ilk test sezonundan sonra verilerle gözden geçirilir.

**Hoca gelişimi:** Hocalar da yaşlanır ve gelişir. Başarılı bir sezon taktik bilgisini, çok genç oynatmak genç geliştirmeyi biraz artırır.

## Analist

**Analist (Halit kararı, 2026-12-06):** Antrenör gibi kiralanan ikinci personeldir; maçları analiz eder. Analisti olmayan kulüp maç sonu ve rakip raporu almaz, rakibin gizli bilgilerini görmez, karşı taktik etkisi artmaz.

| Özellik       | Neyi etkiler                                                              |
| ------------- | ------------------------------------------------------------------------- |
| Maç okuma     | Maç sonu raporunun derinliği                                              |
| Rakip analizi | Rakip raporunun derinliği ve karşı taktiğin maça etkisi                   |
| Gözlem        | Rakibin gizli rollerinden ve takım talimatlarından ne kadarının göründüğü |

Özellikler 1–20'dir (ekranda ×5); her analist 1 güçlü ve 1 zayıf yönle üretilir, genel seviyesi antrenördeki gibi dağılır (çoğu orta, birkaçı çok iyi, birkaçı zayıf).

- **Kiralama:** Antrenörle aynı kurallar (bkz. Antrenör › Doğrudan anlaşma ve antrenör scout'u): scout her hafta kulübe özel ayrı bir **analist aday listesi** getirir, sabit maaş + tek seferlik imza ücreti, 1–3 sezon sözleşme, erken kovmak kalan maaşın yarısı, haftada en fazla bir analist imzalanır. Adayların seviyesi ilk 11 ortalama MY'sine göre; listenin uzunluğunu ve seviye kaymasını scout ağı belirler. Bot kulüpler analistini kendiliğinden tutar. Analistin adı, yaşı ve özellikleri herkese açık; maaşı, imza ücreti ve aday listesi yalnızca sahibine görünür.
- **Maç sonu raporu:** Her maç kesinleşince yalnızca kulübün menajerine. Maç okuma arttıkça rapor derinleşir: (1) sonuç özeti, en iyi ve en kötü oyuncu; (2) gol yenen ve atılan bölgeler, kondisyonu çok düşenler, sakatlık ve kartlar; (3) neyin işe yarayıp neyin yaramadığı (Taktik ve maç motoru'ndaki karşı taktik tablosuna göre) ve sıradaki maç için bir öneri.
- **Rakip raporu:** Taktik ekranındaki herkese açık rakip analizi (Taktik ve maç motoru › Rakip analizi) analistten bağımsız kalır; analist bunun üstüne yorum ekler. Sıradaki maçın rakibinin son 3 maçından: kullandığı dizilim, en tehlikeli oyuncusu, gol yediği bölge ve karşı taktik önerisi. Rakip analizi arttıkça rapor derinleşir (düşük seviyede yalnızca dizilim ve tehlikeli oyuncu).
- **Rakibin gizlilerini görme:** Rakip kartında (taktik sayfası) bugün gizli olan roller ve takım talimatları, Gözlem eşiklerine göre kısmen görünür (eşik başına bir bilgi). Görünen bilgi, rakibin o an kayıtlı taktiğidir; maç başlayana kadar değişebilir.
- **Maça küçük etki:** Kaydedilen taktik rakibe karşı tabloya göre doğru bir karşı taktikse, karşı taktiğin etkisi analistin Rakip analizi ile en çok `analyst.counterBonusMax` kadar artar. Motor kimliğe bağlı değildir: etki maç girdisine bir çarpan olarak yazılır. Büyüyen, "Taktiklerin birbirini kesmesi" tablosundaki etkilerdir (savunma hattı, pres, genişlik, hava hakimiyeti, kontra) ve yalnızca takımın **lehine** olanlar: hücumda da savunmada da (kullanıcı isteği, 2026-12-08, motor 0.31.0). Karşı taktiğin bedeli ve rakibin talimatları (sertlik, markaj, ofsayt tuzağı...) büyümez. Önce bonus topa sahipken bütün taktik etkilerini büyütüyordu: rakibin savunma talimatları da güçleniyor, savunmaya dayanan karşı taktikte (derin blok + kontra) hiçbir şey değişmiyordu. Ölçülen etki (en yüksek bonus, eşit takımlar, maç başına puan): uzun top +0,13, derin blok +0,04, geniş oyun +0,05.

- **Canlı öneri (Halit kararı, 2026-12-06):** Canlı maçta menajerin takımı öne geçince ya da geriye düşünce antrenör ve analistten iyi olanı (antrenörde Taktik bilgisi, analistte Maç okuma) bir öneri yapar; ikisi de yoksa öneri gelmez. Öneri yalnızca menajere görünür ve kendiliğinden uygulanmaz: "Uygula" normal bir canlı taktik değişikliği gönderir (hak ve devreye girme kuralları aynı). Öne geçince temkin (tempo düşer; 70'ten sonra anlayış, hat ve tempo bir kademe geri), geriye düşünce hücum (anlayış artar; 60'tan sonra anlayış, pres ve tempo bir kademe ileri). Danışmanın özelliği 8'in altındaysa yalnızca genel bir söz, 8 ve üstü somut talimat, 15 ve üstü 75'ten sonra geride uzun top da önerir. Eşikler önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09).

- **Maç içi danışman (kullanıcı kararı, 2026-12-08; sayılar Hamıbıra onayı, 2026-12-09):** Canlı öneri skor değişikliğinin dışında da konuşur. Danışman yine antrenör ve analistten iyi olanıdır (antrenörde Taktik bilgisi, analistte Maç okuma); öneriler yalnızca menajere görünür, kendiliğinden uygulanmaz ("Uygula" normal bir canlı taktik değişikliği ya da oyuncu değişikliği gönderir; hak ve devreye girme kuralları aynı). Öneri hiçbir zaman yanlış değildir: zayıf danışman geç ve genel, iyi danışman erken ve somut konuşur (8 altı yalnızca ne gördüğünü söyler, 8 ve üstü somut talimat önerir, 15 ve üstü rakibin en tehlikeli kanadını ve oyuncusunu da söyler).
  - **Rakibi okuma:** Danışman rakibin oyununu maçta görünenden okur: uzun top oranı, ortaların sıklığı ve en çok kullanılan kanat, pres (rakibin bizim yarı sahamızda top kazanması), uzaktan şut, hücum ağırlığı. Okuma bir kez gelir: danışman 20 iken 15. dakikada, her eksik puan için 1 dakika sonra (1'de 34. dakika). 8 ve üstü danışman karşı taktik tablosuna göre bir karşılık önerir (ör. yoğun prese ya da yüksek hatta uzun top, hücumcu rakibe derin blok, dar savunan rakibe geniş oyun). Öneri yanlış olmasın diye maçta görülenden yalnızca gözlem söylenir (pres ve hücum anlayışı olaylardan güvenilir okunmaz); karşılık ya analistin gördüğü talimata ya da bizim taktiğimizin o duruma karşı zayıf kaldığı yere dayanır (ör. uzun top oynayan rakibe karşı yüksek hat, orta açan rakibe karşı dar savunma, bizim yarı sahamızda top kaybederken kısa pas).
  - **Analistin gördüğü:** Analist ayrıca rakibin o an geçerli gizli bilgilerini Gözlem'i kadar görür; eşikler maç öncesi rakip kartıyla aynıdır (anlayış, pres, savunma hattı, tempo, genişlik, pas stili, sonra roller). "O an geçerli" asıl taktik, devreye girmiş canlı değişiklikler ve o an etkin senaryo taktiğidir; yayında henüz gösterilmemiş dakikalar hiçbir zaman görünmez. Antrenör ve analisti olmayan kulüp yalnızca maçta görüneni okur.
  - **Devre arası:** İlk yarının kısa özeti (şut, topa sahip olma, rakibin oyunu) ve ikinci yarı için bir öneri.
  - **Yorgunluk ve kart:** Kondisyonu %55'in altına düşen oyuncu için ve 60. dakikadan sonra sarı kartlı oyuncu için (oyuncu başına bir kez) değişiklik önerisi. 8 ve üstü danışman yedeklerden aynı ya da en yakın mevkiden en uygun oyuncuyu adıyla önerir; 8 altı yalnızca uyarır. Değişiklik hakkı bittiyse bu öneri gelmez.
  - Sayılar `settings` › `liveAdvice.rules` içindedir.

Sayılar `settings` › `analyst.*` içindedir (maaş ve imza ücreti antrenör formülüyle). Rapor seviyelerinin eşikleri, Gözlem eşikleri ve `analyst.counterBonusMax` önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09); ilk test sezonundan sonra verilerle gözden geçirilir.

## Stadyum ve ekonomi

Gelirin çoğu ligden eşit dağılır, başarı ve stadyum farkı sadece üstüne eklenir. Lider ile sonuncu arasındaki yıllık gelir farkı yaklaşık 1,5 katı geçmez.

| Gelir kalemi     | Pay (başlangıç) | Nasıl dağılır                                                           |
| ---------------- | --------------- | ----------------------------------------------------------------------- |
| Lig ortak geliri | %60             | Her kulübe eşit, sezon başında                                          |
| Bilet geliri     | %25             | Kapasite × doluluk. Doluluk; form, rakibin gücü ve derbi etkisine bağlı |
| Performans primi | %15             | Galibiyet ve beraberlik başına; sezon sonunda ilk 3'e sıralama ödülü    |
| Sponsor          | Ek gelir        | Sezonluk sponsor anlaşması (aşağıda); paylara dahil değil               |

**Giderler:** Oyuncu ve hoca maaşları, tesis bakımı ve yatırımlar.

**Stadyum:** 5 seviye. Her seviye kapasiteyi artırır ama inşaat zaman alır ve her seviyede bakım maliyeti yükselir. Bilet geliri kapasiteyle orantılıdır. Ev sahibi avantajı stadyum seviyesinden bağımsız, sabit ve küçüktür.

**Altyapı tesisi:** Aynı mantıkla 5 seviye (etkisi PAF bölümündeki tabloda). Stadyum ile altyapı aynı bütçeden beslenir.

**Tesis sayıları (Hamıbıra kararı, 2026-12-02):** İnşaat süresi seviyeye göredir: **2. seviye 3 gün, 3. seviye 5 gün, 4. seviye 7 gün, 5. seviye 10 gün** (1'den 5'e toplam 25 gün). **Değişti (kullanıcı kararı, 2026-12-09):** önce her seviye 14 gündü (1'den 5'e 56 gün, sezonun üçte biri); asıl sınır zaten bedel olduğu için süre yalnızca bekletiyordu. Süren inşaatlar da başladıkları andan yeni süre kadar sonra biter (hiçbiri uzamaz). **Yeniden değişti (kullanıcı kararı, 2026-12-10):** 2 / 3 / 5 / 7 gün (toplam 17) biraz kısa bulundu, 3 / 5 / 7 / 10 gün oldu. Bitiş anı inşaat başlarken yazıldığı için o sırada süren inşaatlar eski süreyle biter. Bedel inşaat başlarken peşin ödenir, başlayan inşaat iptal edilmez; inşaat bitene kadar eski seviye ve eski bakım geçerlidir. Stadyum ve altyapı ayrı ayrı inşa edilebilir, bir tesiste aynı anda tek seviye. Bakım, maaşlar gibi her hafta maçtan sonra ödenir.

| Seviye | Stadyum kapasitesi | Stadyum yükseltme | Stadyum bakımı / sezon | Altyapı yükseltme | Altyapı bakımı / sezon |
| ------ | ------------------ | ----------------- | ---------------------- | ----------------- | ---------------------- |
| 1      | 12.000             | –                 | 200 bin €              | –                 | 150 bin €              |
| 2      | 18.000             | 2,5 M €           | 350 bin €              | 1,5 M €           | 250 bin €              |
| 3      | 25.000             | 4 M €             | 550 bin €              | 2,5 M €           | 400 bin €              |
| 4      | 32.000             | 6 M €             | 800 bin €              | 4 M €             | 600 bin €              |
| 5      | 40.000             | 9 M €             | 1,1 M €                | 6 M €             | 850 bin €              |

Sayılar `settings` › `facility.constructionDays` (2.–5. seviyenin süresi, sırayla), `facility.stadium`, `facility.academy` içindedir.

**Scout ağı (Halit kararı, 2026-12-04):** Stadyum ve altyapının yanında üçüncü tesis. Aynı kurallar geçerlidir: 5 seviye, aynı inşaat süreleri (3 / 5 / 7 / 10 gün), peşin bedel, haftalık bakım, aynı anda tek seviye. Antrenör, genç yetenek avcısı ve analist aday listelerinin uzunluğunu ve kalitesini belirler (bkz. Antrenör › Doğrudan anlaşma ve antrenör scout'u). Her kulüp seviye 1'le başlar.

| Seviye | Aday sayısı / hafta | Aday seviyesi kayması | Yükseltme | Bakım / sezon |
| ------ | ------------------- | --------------------- | --------- | ------------- |
| 1      | 3                   | 0                     | –         | 100 bin €     |
| 2      | 3                   | +0,5                  | 1 M €     | 175 bin €     |
| 3      | 4                   | +1                    | 1,75 M €  | 275 bin €     |
| 4      | 4                   | +1,5                  | 2,75 M €  | 400 bin €     |
| 5      | 5                   | +2                    | 4 M €     | 575 bin €     |

Aynı tablo genç yetenek avcısı ve analist adaylarına da uygulanır (üç liste ayrıdır). Kayma, antrenör adaylarında altı özellik ortalamasına, analist adaylarında özellik seviyesine, avcı adaylarında yeteneğe (1–20) eklenir. Sayılar `settings` › `facility.scoutNetwork` içindedir. Tablo önerildiği gibi kaldı (altyapı tablosunun yaklaşık üçte ikisi; Hamıbıra onayı, 2026-12-09).

**Sponsor (Halit kararı, 2026-12-04):** Her sezon başında (kulüp lige ilk katıldığında da) kulübe 3 sponsor teklifi gelir; menajer birini seçer, seçim sezon boyunca değişmez. Seçmeyen kulübe ve bot kulüplere sabit teklif kendiliğinden verilir. Sponsorlar oyun içi uydurma markalardır; seçilen sponsorun adı kulüp sayfasında ve maç ekranında görünür.

| Teklif  | Ödeme                                                           |
| ------- | --------------------------------------------------------------- |
| Sabit   | Sezon başında 1 M €                                             |
| Hedefli | Sezon başında 400 bin €; sezon sonunda hedef tutarsa +1,4 M €   |
| Karışık | Sezon başında 700 bin €; sezon sonunda hedef tutarsa +600 bin € |

**Hedef**, kulübün sezon başındaki ilk 11 gücü sırasına göre belirlenir (ör. gücü ligde 9. olan kulübe "ilk 8"); güçlü kulübün hedefi yüksek, zayıfınki düşük olduğu için sponsor kartopu yaratmaz. Sayılar `settings` › `economy.sponsor` içindedir. Tutarlar ve hedef kuralı önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09); gelir farkı sınırına (1,5 kat) karşı 20 sezonluk simülasyon her test koşusunda ölçer (`apps/server/src/league/sponsor-balance.test.ts`).

**Kredi (kullanıcı isteği, 2026-12-07):** Menajer kulübü için ligden kredi çekebilir; vadesinde ödenmeyen borç puan cezası ve transfer yasağı getirir.

- **Kim, ne kadar:** Yalnızca menajerli kulüpler (bot kulüp çekmez). Aynı anda tek kredi; borç bitince yenisi çekilebilir. Tutar 0,5 M € adımlarla 0,5–5 M €; para hemen bütçeye girer.
- **Faiz:** %10, çekerken sabitlenir: geri ödenecek tutar çekilenin 1,1 katıdır (5 M € çeken 5,5 M € öder). Erken ödemede faiz indirimi yoktur.
- **Vade ve plan:** Vade 10 maçtır; kulübün resmî maçları (lig, kupa, play-off) sayılır (dostluk maçı sayılmaz; admin'in hükmen verdiği ya da iptal ettiği maç da sayılır). Menajer krediyi çekerken planı seçer, sonradan değiştiremez:
  - **Taksitli:** Her maçtan sonra borcun onda biri kullanılabilir bütçeden kendiliğinden kesilir. Bütçe yetmezse ne varsa alınır, kalanı gecikmiş taksit olur ve sonraki maçlarda önce o tahsil edilir. Gecikmiş taksiti olan kulübe gecikme ödenene kadar transfer yasağı uygulanır.
  - **Vade sonunda:** Ara taksit yoktur; 10. maçtan sonra borcun tamamı kullanılabilir bütçeden kendiliğinden çekilir.
- **Erken ödeme:** Menajer istediği an borcun bir kısmını ya da tamamını kullanılabilir bütçesinden öder. Taksitli planda ödeme önce gecikmiş taksiti kapatır.
- **Ödenmezse:** Vade dolduğu maçtan sonra borç kalırsa (bütçede ne varsa alınır) kulübün **3 lig puanı silinir**, borç bitene kadar **transfer yasağı** başlar ve kalan borca **5 maç ek süre** verilir. Ek süre sonunda yine borç kalırsa yeniden 3 puan silinir ve 5 maç daha verilir; borç bitene kadar böyle sürer. Puan cezası o maçın sezonunun lig tablosundan düşer (puan eksiye inebilir) ve tabloda işaretlenir; ceza haber olarak duyurulur.
- **Transfer yasağı:** Açık artırmada teklif veremez, takas teklifi gönderemez ve kabul edemez (başka kulüp de ona takas teklif edemez). Oyuncu satmak (havuza koymak, lige direkt satış) serbesttir: borcu ödemenin yoludur.
- **Görünürlük:** Kredinin ayrıntısı yalnızca kulübün sahibine açıktır; puan cezası herkesin gördüğü tablodadır.
- **Sıfırlamalar:** Ligi sıfırlayınca krediler ve puan cezaları silinir. Ligi yeniden başlatınca ve sezon numarası geri alınınca o sezonların puan cezaları silinir; kredi ve ödenmiş taksitler olduğu gibi kalır (kesilen maaşlar gibi).
- Sayılar `settings` › `loan.*` içindedir. Taksitli planda gecikmenin puan değil yalnızca transfer yasağı getirmesi Hamıbıra seçimidir (puan cezası iki planda da vade sonunda).

**Kartopu önlemleri:**

- Gelirin %60'ı eşit dağılır.
- Maaş tavanı: toplam maaş, lig ortak gelirinin belirli bir katını geçemez.
- Tesis seviyelerinde azalan getiri ve artan bakım.
- Açık artırmada bloke kuralı ve oyuncu satışında %15 kesinti.
- Büyük anlar mekaniğinde zayıf takım bonusu.
- Sezon sonu sıralamasında son 3 takım, bir sonraki açık artırmada 12 saat erken teklif verme hakkı alır (isteğe bağlı, testle karar verilecek).

## Taktik ve maç motoru

Maç motoru olay tabanlıdır: her adımda topun hangi bölgede kimde olduğuna göre bir sonraki olay (pas, dribling, şut, faul, kayıp) olasılıkla seçilir. Taktik ayarları ve oyuncu özellikleri bu olasılıkları değiştiren çarpanlardır.

**Kullanıcının belirledikleri:**

- **Formasyon:** 4-4-2, 4-3-3, 4-2-3-1, 3-5-2, 5-3-2 vb.
- **Roller:** Her mevki için 2–3 rol, ör. kanatta "klasik kanat" (çizgiye iner, orta yapar) ya da "ters ayaklı kanat" (içe kat eder, şut çeker). Rol, yuvadaki mevkinin rollerinden biri olmalıdır; uymayan rol (elle gönderilen istek, eski kayıt) kayıtta ve maçta yuvanın varsayılan rolüne çevrilir.
- **Takım talimatları:** Oyun anlayışı (defansif–hücumcu), pres yoğunluğu, savunma hattı yüksekliği, tempo, oyun genişliği, pas stili (kısa–uzun).
- **Senaryo taktikleri:** Kullanıcı önceden "geride kalırsak" ve "öne geçersek" senaryoları için yedek taktik ve oyuncu değişiklikleri kaydeder. Maç sırasında da taktik değiştirilebilir (bkz. Maç ekranı › Canlı taktik değişikliği).

**Mevki dışı oynama (Halit kararı, 2026-12-06):** Oyuncu konduğu yuvada o mevkinin özellik ağırlıklarıyla oynar; kendi mevkisi değilse gücünden (1–100) mesafeye göre ceza düşülür. Aynı ceza yedek seçiminde de kullanılır, taktik sahasında oyuncunun dairesinin köşesinde görünür. **Ceza maçta da özelliklerden düşülür (Halit isteği, 2026-12-08; motor 0.30.0):** mevki dışı oynayan oyuncunun bütün saha özelliklerinden (teknik, zihinsel, fiziksel) ceza × 19/99 düşülür (−3 ≈ −0,58, −25 ≈ −4,8 özellik puanı); böylece yuvadaki gücü tam ceza kadar azalır. Kendi mevkisindeki oyuncu etkilenmez; kaleci ↔ saha kuralı aynıdır (oynayamaz). Oyuncu değişikliğinde, senaryo formasyonunda ve canlı taktik değişikliğinde ceza yeni yuvaya göre yeniden hesaplanır. **Otomatik dizilim (Halit kararı, 2026-12-06):** Önce herkes kendi mevkisinin yuvasına konur (aynı mevkiden fazla oyuncu varsa MY'si yüksek olan). Kendi mevkisinden oyuncu kalmayan yuva, yuvadaki gücü en yüksek oyuncuyla dolar (o mevkinin ağırlıklarıyla MY eksi ceza).

| Mesafe                 | Örnek                                                                                          | Ceza    |
| ---------------------- | ---------------------------------------------------------------------------------------------- | ------- |
| Yan yana, aynı hat     | STP↔SLB↔SĞB, DOS↔MO↔OOS, SLO↔SĞO, SLK↔SĞK, SLO↔SLK                                             | −3      |
| Yakın komşu            | STP↔DOS, bek↔aynı kanadın orta sahası, MO↔kanat orta saha, OOS↔kanat, OOS↔forvet, kanat↔forvet | −6      |
| İki adım öte           | DOS↔OOS, STP↔MO, bek↔aynı kanadın kanadı, bek↔DOS, MO↔forvet                                   | −12     |
| Farklı bölge           | STP↔OOS, STP↔kanat orta saha, bek↔MO, DOS↔forvet                                               | −18     |
| Uç uca                 | savunma↔forvet ya da kanat forvet                                                              | −25     |
| Kaleci ↔ saha oyuncusu |                                                                                                | oynamaz |

Tablonun tamamı `packages/engine` › `position-penalty.ts` içindedir (web için aynısı `packages/shared`'da).

**Taktiklerin birbirini kesmesi:**

| Taktik                       | Güçlü olduğu durum                                                                     | Zayıf kaldığı durum                                                                                              |
| ---------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Yüksek savunma hattı         | Rakibi kendi yarı sahasına hapseder                                                    | Hızlı forvetlere ve uzun topa karşı                                                                              |
| Yoğun pres                   | Teknikçe zayıf, kısa pasla çıkan rakibe karşı                                          | Kondisyon çabuk biter, 60. dakikadan sonra düşüş                                                                 |
| Geniş oyun + orta            | Kafa vuruşu iyi forvetle, dar savunan rakibe karşı                                     | Uzun stoperli, hava toplarında güçlü savunmaya karşı                                                             |
| Derin blok + kontra          | Hücumcu, yüksek hat oynayan rakibe karşı                                               | Rakip de geride bekleyince gol yolları kapanır                                                                   |
| Düşük pres (alçak blok)      | Topa sahip olmak isteyen kısa paslı rakibe, teknikçe zayıf rakibe karşı                | Kanattan orta yapan geniş rakibe karşı; rakip kendi yarısında rahat dolaşır                                      |
| Derin savunma hattı          | Uzun top ve hızlı forvet oynayan rakibe karşı                                          | Topa sahip olmak isteyen kısa paslı rakibe karşı; rakip kendi yarısında rahat ilerler, ceza sahası önü boş kalır |
| Hücumcu oyun anlayışı        | Gerideyken; son üçte bire daha çok adam gelir                                          | Güçlü ve kontracı rakibe karşı; top kaybında kontraya açık kalır                                                 |
| Beşli savunma (5-3-2, 5-4-1) | Ceza sahası ve önünde kalabalık; az pozisyon verir                                     | Rakip yarıya az adam taşır, az pozisyon üretir; kanattan kalabalık gelen 4-3-3'e karşı                           |
| Üçlü savunma (3-5-2, 3-4-3)  | Orta saha ya da kanat forvetleriyle hücumda kalabalık                                  | Ceza sahası kanadı seyrek; kanattan gelen rakibe karşı                                                           |
| Yüksek tempo                 | Yoğun pres yapan rakibe karşı: top pres gelmeden çıkar, presi kıran pas kontraya döner | Alçak blokta bekleyen rakibe karşı aceleyle top kaybı; kondisyon çabuk biter                                     |
| Düşük tempo                  | Alçak blokta bekleyen rakibe karşı sabırla boşluk arar; kondisyon korunur              | Yoğun pres yapan rakibe top kaptırır                                                                             |

- Oyun genişliği talimatı savunmada da geçerlidir: dar oynayan takım dar savunur.
- **Etkinin büyüklüğü orta:** doğru karşı taktik kazanma olasılığını yaklaşık 5–10 puan değiştirir; bu kabaca ev sahibi avantajı kadardır ve büyük kadro farkını kapatmaz. Büyüklük `settings` ile ayarlanır (test sezonundan sonra veriye göre). Her taktiğin bir bedeli olmalı: hiçbir taktik her rakibe karşı üstün olmamalı.
- **Yüksek hattın bedeli (kullanıcı isteği, 2026-12-09, motor 0.37.0; sayılar Hamıbıra onayı, 2026-12-09):** Yüksek savunma hattının (4–5) uzun topa açıklığı dengeli rakibe karşı yarıya indi (`MODEL.longBall.highLineShare` 0,5). Uzun topu atan takım geride bekliyorsa hat daha çok öne çıkmış sayılır: atan takımın kendi hattının 3'ün altındaki her kademesi için pay 0,15 artar (`highLineDeep`; hat 2'de 0,65, hat 1'de 0,8). Pay üç etkiyi birden ölçekler: uzun topun tutması, hattın arkasına atılan topun tutması ve topun arkaya gitme sıklığı. Derin hattın (1–2) uzun topa karşı koruması, hız yarışı (hızlı forvet), kontraya açıklık ve rakibi hapsetme aynıdır; hiçbir takımın hattı 3'ün üstünde değilse maç birebir aynıdır.
  - **Bulgu:** Taktik tipleri tablosunda (aynı kadro, yalnızca talimatlar farklı; `sim --archetypes`, dört kadro × 12.000 maç; 1,38 puan = eşit) "pres + yüksek hat" ortalaması 1,27 idi ve direkt uzun top ona karşı 1,71 alıyordu (kabaca 11 kazanma puanı; hedef 5–10). Kaybettiren pres değil hattı: hat 5 tek başına nötr rakibe karşı maç başına −0,07, direkt oynayan rakibe karşı −0,23 puan; yoğun pres tek başına +0,05. Hattın bedelinin tamamı bu üç uzun top etkisinden geliyordu; kapatılınca yüksek hat nötr rakibe karşı +0,02 idi (hapsetmenin kazancı).
  - **Geride bekleyen rakip:** Pay herkese aynı (0,5) olunca derin blok + kontranın yüksek hatta karşı üstünlüğü de siliniyordu (tabloda 1,49 → 1,40). Bu üstünlüğün çoğu kontradan değil, derin takımın yerleşik oyunda arkaya attığı toplardan geliyordu (kontra toplarında tam açıklık denendi; etkisi ±0,02). Pay bu yüzden atan takımın hattına bağlandı: yüksek hattın iki doğal rakibi (derin blok, direkt oyun) kazançlı kalır, nötr ve geniş oynayan rakip bedavadan kazanmaz.
  - **Ölçüm (önce → sonra):** Taktik tipleri tablosu: pres + yüksek hat 1,27 → 1,32, direkt uzun top 1,46 → 1,43, diğer dördü 1,37–1,40. Yüksek hatta karşı: direkt uzun top 1,71 → 1,59, derin blok 1,49 → 1,47, dengeli 1,49 → 1,46, geniş + orta 1,58 → 1,48; pres + yüksek hat kısa pasa karşı 1,47 alır. İlk ayardaki (motor 0.8.0) değerlere döndü: aralık 1,32–1,45, direkt oyun yüksek hatta karşı 1,58, derin blok 1,48. Başlangıç kadrolarında (3000 maç, gürültü ±0,025): hat 5 nötr rakibe 1,31 → 1,37, direkt rakibe 1,16 → 1,22 (8000 maç); pres + yüksek hat tipi nötr rakibe 1,32 → 1,35, direkt uzun topa 1,11 → 1,16, derin bloğa 1,33 → 1,34. Direkt uzun topun kaybettiği eşleşme derin bloktur (başlangıç kadrolarında 1,27).

**Ayrıntılı talimatlar (Halit kararı, 2026-12-01):** Takım talimatlarına ek olarak seçilir. Her birinin varsayılanı (kalın) talimatın olmadığı durumdur: kimse değiştirmezse maç aynen oynanır. Diğer talimatlar gibi maçtan önce gizlidir, senaryo taktiklerinde ("geride kalırsak / öne geçersek") ayrıca seçilebilir (yakın markaj hariç). Etkinin büyüklüğü yukarıdaki kuralla aynıdır (`settings` › `engine.tacticStrength`).

| Talimat       | Değerler                             | Güçlü olduğu durum                                                                                                                      | Bedeli / zayıf kaldığı durum                                                                                             |
| ------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Top kazanınca | **Dengeli** / Hemen ileri / Topu tut | Hemen ileri: hücumcu ve yüksek hat oynayan rakibe karşı kontra. Topu tut: pres yapmayan rakibe karşı topa sahip olma, kondisyon korunur | Hemen ileri: top kaybı artar. Topu tut: yoğun preste kendi yarı sahada top kaybı, kontra fırsatı kaçar                   |
| Markaj        | **Alan** / Adam adama                | Adam adama: tekniği zayıf rakibe karşı daha çok top kazanılır                                                                           | Dribling ve hızı iyi oyuncu adamını geçince arkada boşluk kalır; kondisyon daha çabuk düşer                              |
| Ofsayt tuzağı | **Kapalı** / Açık                    | Hızlı forvete atılan ara pası keser; yüksek savunma hattıyla daha etkili                                                                | Savunmacıların pozisyon alması düşükse tuzak bozulur, forvet kaleciyle karşı karşıya kalır                               |
| Hücum yönü    | **Karışık** / Sol / Merkez / Sağ     | Atakların çoğu seçilen taraftan gelir; rakibin o taraftaki savunmacısı zayıfsa avantaj                                                  | Oyun tahmin edilebilir olur; o tarafta güçlü savunmacısı olan rakibe karşı ataklar tıkanır                               |
| Oyun kurulumu | **Karışık** / Kısa / Uzun            | Kısa: pres yapmayan rakibe karşı topla rahat çıkış. Uzun: presi atlar, uzun boylu ve kafası iyi forvetle işe yarar                      | Kısa: yoğun preste kaleci ve stoperler hata yapar. Uzun: top kaybı artar, hava toplarında güçlü stoperlere karşı etkisiz |
| Sertlik       | Dikkatli / **Normal** / Sert         | Sert: daha çok top kazanılır, teknik rakip yıldırılır. Dikkatli: kartı olan oyuncular kart görmez                                       | Sert: daha çok faul, kart ve penaltı. Dikkatli: daha az top kazanılır                                                    |
| Yakın markaj  | **Yok** / rakipten 1 oyuncu          | Seçilen rakip oyuncunun topla buluşması ve başarısı azalır                                                                              | Markajı yapan oyuncunun (o bölgeye en yakın savunma oyuncusu, motor seçer) kondisyonu düşer, kendi bölgesi boşalır       |

- Yakın markajda oyuncu, maçtan önce görünen rakip ilk 11'den seçilir. Seçilen oyuncu maçta oynamıyorsa talimatın etkisi olmaz.
- **Sertlik ayrıntıları (kullanıcı isteği, 2026-12-08, motor 0.31.0; tablodaki iki kural önce motorda yoktu):** "Teknik rakip yıldırılır": sert oynayan takıma karşı, tekniği (top kontrolü ya da çalım becerisi) ortalamanın üstündeki oyuncu topu daha çok kaybeder; fark tekniğiyle büyür, ortalama ve altındaki oyuncuda ek etki yoktur. "Kartı olan oyuncular kart görmez": dikkatli oynayan takımda sarı kartı olan oyuncu faulden ikinci sarı ya da kırmızı görmez (kavga kartları bunun dışındadır). Yıldırmanın büyüklüğü (`MODEL.options.aggressionIntimidate`) önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09).
- **Uzun kurulumun bedeli: ikinci top (Hamıbıra kararı, 2026-12-09, motor 0.36.0):** Uzun kurulumda kendi savunma üçlüsünden forvetlere atılan top havada kaybedilince, topu kazanan savunmacı kafayla ileri uzaklaştırabilir: top rakibe orta sahada düşer ve rakip oradan hızlı hücuma çıkar (uzun top atan takımın forvetleri ileride, orta sahası atlanmıştır). Bunun olasılığı rakip savunma hattının hava gücü ile topun atıldığı bölgedeki forvetlerin hava gücü arasındaki farka bağlıdır: havada güçlü stoperlere karşı artar, kafası iyi forvetlerle azalır. Savunma hattının arkasına atılan uzun topta (koşu yarışı) ve uzun kurulum seçmeyen takımda bu kural yoktur. Önce uzun kurulum hiçbir rakibe karşı zarar ettirmiyordu (kaybedilen top rakibe kendi sahasının dibinde, zararsız bir yerde geçiyordu). Ölçüm (3000 maç, seçen takımın maç başına puanı; önce → sonra): nötr rakip +0,08 → +0,01, havada güçlü stoperler 0,00 → −0,06, yoğun presli rakip +0,07 (kafası iyi forvetlerle birlikte +0,11 → +0,07), yalnız kafası iyi forvetler +0,03. Sayılar (`MODEL.options.buildSecondBall`, `buildSecondAerial`) önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09).
- **Bedava talimatlara bedel (kullanıcı isteği, 2026-12-17, motor 0.41.0):** Taktik adaleti ölçümünde üç talimatın bedeli kazancından küçüktü ve hiçbir rakip tipine karşı zarar ettirmiyordu: ofsayt tuzağı, sert oyun ve hemen ileri. Tek tek küçüktüler (maç başına +0,03 ile +0,05 puan), ama küçük kazançlar üst üste binince her rakibi yenen bir taktik çıkıyordu: serbest çalım + hedef forvet + hemen ileri + ceza sahasına gir + ofsayt tuzağı + sert oyun, 3-4-3 ile sekiz rakip tipinin (altı taktik tipi, havada güçlü stoperler ve onlarla derin blok) hepsine +0,14 ile +0,28 puan, ortalama +0,20 (kabaca ev sahibi avantajının %80'i). Tablodaki bedeller büyütüldü: tuzak tutmayınca forvet daha sık kaleciyle karşı karşıya kalır (`trapBeaten` 0,2 → 0,4); sert oyun daha az top kazanır, daha çok faul yapar ve kart görür (`aggressionWin` 0,25 → 0,2, `aggressionFoul` 0,25 → 0,4, `aggressionCard` 0,2 → 0,3); hemen ileri oynayan takımın aceleyle attığı paslar daha çok kaybedilir (`transitionRush` 0,18 → 0,21). Ölçüm (sekiz rakip tipi × 1500 maç; önce → sonra, ortalama): birleşik taktik 3-4-3 ile +0,20 → +0,07, 4-4-2 ile +0,12 → +0,05 (iki rakip tipi sıfırlar); tuzak +0,04 → −0,02 (yüksek hat ve iyi pozisyon alan savunmayla +0,05), sert +0,05 → −0,01, hemen ileri +0,03 → −0,02. Talimat seçmeyen takımların maçı birebir aynıdır.
- **Zayıf seçeneklere karşılık (kullanıcı isteği, 2026-12-17, motor 0.42.0):** Taktik adaleti ölçümünde dört seçenek hiçbir durumda kazandırmıyor, seçen her rakibe karşı zarar ediyordu: düşük pres (pres 1, altı taktik tipine karşı maç başına −0,05 ile −0,14 puan), yakın markaj (rakibin yıldızına −0,01, sıradan orta sahaya −0,09), içeri davet et (en iyi durumunda, havada güçlü savunmayla −0,03) ve oyuncuya ileri çık (hücumcu beklerle ve golcü orta sahayla −0,05). Orta sahaya yerinde kal ise bedavaydı (nötr rakibe +0,07). Her birine tablodaki güçlü durumunda bir karşılık verildi, bedeli kaldı (3000 maç, gürültü ±0,035; önce → sonra):
  - **Düşük pres alçak blok kurar:** Pres 3'ün altındayken rakip kendi yarısında ve orta sahada rahat dolaşır, ama kendi ceza sahamızın önünde (son üçte bir) blok yerini korur ve topa sahip oyuncuya normal pres gibi basar (`counters.lowBlockHold` 1). Önce düşük pres sahanın her yerinde gevşekti; kazancı yalnızca kondisyon ve daha az fauldu. Pres 1 (sekiz rakip tipi × 1200 maç): kısa paslı hakimiyet takımına +0,08, teknikçe zayıf rakibe +0,06, kanattan orta yapan geniş takıma −0,07, diğerlerine −0,01 ile +0,01; ortalama +0,01 (pres 2: −0,01).
  - **Yakın markaj:** Markajdaki oyuncu topla daha az buluşur (ağırlığı −%45 → −%60) ve daha çok zorlanır (pas, çalım ve top kontrolü ÷1,3 → ÷1,45); markajcının bıraktığı boşluk aynı. Yıldıza −0,01 → +0,07, sıradan orta sahaya −0,09 → −0,03. Çift markaj yıldıza karşı yine daha güçlüdür (+0,14).
  - **İçeri davet et:** Merkez daha sıkı kapanır (ceza sahası çevresinde merkeze pas ÷1,05 → ÷1,3) ve ortanın başarısı ceza sahasındaki hava gücü farkına daha duyarlıdır (puan başına 0,15 → 0,5). Havada güçlü savunmayla −0,03 → +0,03, merkezden oynayan rakibe +0,07, nötr rakibe −0,02 → +0,02, hava gücü yüksek rakibe −0,16 → −0,21.
  - **İleri çık:** Oyuncu son üçte birde topla daha çok buluşur (×1,4), daha çok şut (×1,25 → ×1,35) ve orta (×1,4) dener, biraz daha ileride durur; savunmadaki ağırlığı daha az düşer (−%25 → −%15). Karşılığı oyuncunun hücum becerisine bağlıdır: bekler nötr −0,04 → +0,01, ortası iyi bekler −0,05 → +0,02, ortası zayıf bekler −0,05; başlangıç kadrolarında orta sahalar zaten iyi şutçudur (şut ortalaması ~14,6): orta saha +0,04 (golcü −0,05 → +0,01), şutu zayıf orta saha −0,02, hemen ileri oynayan rakibe karşı −0,01.
  - **Yerinde kal:** Oyuncu bölgesini daha az korur (savunmadaki ağırlığı +%35 → +%15), daha geride durur ve daha az ileri pas verir; daha az şut atmaz (az şut bedel değil kazançtı). Orta sahada nötr rakibe +0,07 → +0,02, hemen ileri oynayan rakibe +0,04.
  - Talimat seçmeyen takımların maçı birebir aynıdır. Pres 2 ve altını seçen takımlarda alçak blok kuralı geçerlidir.
- **Savunma hattı ve oyun anlayışına karşılık (kullanıcı isteği, 2026-12-17, motor 0.43.0):** Genel taktik ölçümünde yüksek savunma hattı (4–5) ve hücumcu anlayış (4–5) hiçbir rakipte belirgin kazandırmıyordu (on rakip tipine karşı ortalama −0,02 ile −0,05 puan); gerideyken hücuma çıkmak (senaryo taktiği) bile ±0'dı. Derin hat (1–2) ise üç ölçümün ikisinde neredeyse bedavaydı (+0,03 ile +0,06). Dört değişiklik yapıldı:
  - **Hücumcu anlayış son üçte bire adam getirir:** Topa sahip takımın anlayışı dengeden her hücumcu puan için son üçte birdeki (bant 3–4) pas, çalım ve orta başarı oranı ×1,025 (`defence.support`; savunmadaki kompaktlığın aynası, yalnızca hücumcu yönde). Önce hücumcu anlayış yalnızca şut ve çalım seçimini artırıyordu.
  - **Hücumcu anlayış kontraya daha açık:** Topu kaybeden takımın hücumcu anlayışının kontraya açıklığı puan başına 0,3 → 0,45 (`counters.counterExposureMentality`; yüksek hattınki 0,3 kaldı).
  - **Derin hat kontra kurulumunu iki kez almaz:** Topu kazanan takımın derin hattının kontraya hazırlığı kademe başına 0,2 → 0,1 (`counters.counterSetupLine`; defansif anlayışınki 0,2 kaldı). Önce ikisi aynı katsayıyı ayrı ayrı alıyordu.
  - **Hattın bedeli ve artısı büyüdü:** Derin hattın önü (ceza sahası çevresine pas) kademe başına 0,14 → 0,2 (`counters.lineFront`), yüksek hattın rakibi kendi yarısına hapsetmesi 0,18 → 0,24 (`counters.lineTrap`).
  - Ölçüm (aynı tohumla önce ve sonra, on rakip tipi × 1200 maç, taban 7200; rakipler: nötr, pres + yüksek hat, derin blok + kontra, kısa pas, direkt uzun top, zayıf ve güçlü rakip (±2), hızlı ve yavaş forvetler (±4 hız), teknikçe zayıf): yüksek hat −0,04 → −0,01 (kısa paslıya ve zayıf rakibe +0,05; uzun topa ve derin bloğa −0,06, hızlı forvete −0,04); derin hat +0,01 → −0,02 (direkt uzun topa +0,14; kısa paslıya ve derin bloğa −0,08, güçlü rakibe −0,05); hücum 5 −0,02 → 0,00 (güçlü rakibe ve pres + yüksek hatta −0,06, derin bloğa −0,04); hücum 4 −0,02 (değişmedi); **gerideyken hücum 5 +0,01 → +0,04** (on rakibin dokuzunda artı). Taktik tipleri tablosu (iki kadro, çift başına 800 maç) 1,33–1,42 aralığında kaldı; pres + yüksek hattın en zor rakibi yine direkt uzun top (1,26 ve 1,31; önce 1,20 ve 1,17).
  - Bütün takımlar dengede oynarsa (anlayış ve hat 3) maç birebir aynıdır.
- **Formasyonda sayı üstünlüğü (kullanıcı isteği, 2026-12-17, motor 0.44.0):** Bölgenin gücü oradaki oyuncuların özellik ortalamasıydı: kim olduğu sayılıyor, kaç kişi olduğu sayılmıyordu. Beşinci savunmacı savunmaya bir şey katmıyor, eksilen orta saha ya da forvet ise eksik kalıyordu: 5-3-2 en az atan ve en çok yiyenlerden biriydi (maç başı 1,29 attı, 1,38 yedi; 1,32 puanla sonuncu), 4-4-1-1 ve 4-2-3-1'in karşılığı yoktu (en kötü eşleşmeleri 1,37 ve 1,35). Son üçte bire sayı katıldı (`numbers.ts`):
  - **Hücumda** saldıranın hedef bölgedeki adam yoğunluğu, **savunmada** savunanın topun gerisinde (kendi kalesi tarafında), o şeride yakın adam sayısı hesaplanır. İkisi de yalnızca formasyondan gelir (yuvaların dengeli talimatla ve varsayılan rolle yerleşimi): 5'li savunma ceza sahası ve önünde 4-4-2'den %17–26 kalabalıktır, 3'lü savunmanın ceza sahası kanadı %14–18 seyrektir; 4-3-3 ve 3-4-3 son üçte bire kanattan, 4-3-1-2 ortadan kalabalık gelir, 5-4-1 tek forvetle ceza sahasına %40 az adam taşır.
  - Saldıranın hedefi son üçte birdeyse (bant 3–4) pas, çalım, orta ve uzun topun başarı oranı (hücum yoğunluğu oranı)^0,2 / (savunma sayısı oranı)^1 ile çarpılır; oranlar 4-4-2'ye göredir (`numbers.attack`, `numbers.defence`; taktik gücüyle ölçeklenir). Talimatlar, roller ve oyuncular sayıyı değiştirmez; iki takım da 4-4-2 oynarsa maç birebir aynıdır.
  - Ölçüm (formasyon matrisi, iki kadro tohumu, formasyon başına 4000 maç; önce → sonra): beşliler artık en az yiyen (iki en düşük) ve en az atanlar (5-4-1 attığı 1,32 → 1,21, yediği 1,36 → 1,12; 5-3-2 1,29 → 1,24 ve 1,38 → 1,18; puan 1,37 → 1,42 ve 1,32 → 1,40); 3-4-3 en çok atanlardan ve en çok yiyen (1,36 ve 1,40). 4-4-1-1'in karşılığı 4-3-3 (1,18), 4-2-3-1'inki 5-4-1 (1,26), 5-4-1'inki 4-3-3 (1,25). Formasyon ortalamaları 1,32–1,44 → 1,32–1,43; en altta 4-4-2 ve 3-5-2 (1,32; önce 1,38 ve 1,36). Aynı kadroyla, kural açık ve kapalı (400 maç): 5-3-2'nin 4-4-2'ye karşı yediği xG 1,26 → 1,08, 5-4-1'in 4-3-3'e karşı ürettiği xG 1,21 → 1,05.
  - Botlar 4-4-2 oynarken birçok formasyon onlara karşı 1,48–1,58 puan alıyordu (önce de 4-4-1-1 1,55); botlar artık kendi sabit formasyonunu oynar (bkz. Lig ve sezon yapısı › Bot formasyonu; kullanıcı kararı, 2026-12-17).
- **Tempo kimliği (kullanıcı kararı, 2026-12-18, motor 0.45.0):** Tempo hiçbir rakibe karşı işe yaramıyordu: 14 rakip tipinde etkisi ±0,10 puan içindeydi ve gürültüden ayrılmıyordu (tempo 1 ortalama −0,01, tempo 5 −0,02). Tempoya bir kimlik verildi (yukarıdaki tablodaki iki satır):
  - **Presi kırar:** Presin dengeden yoğun kısmı, presi yiyen takımın temposu dengeden her puan yüksekse ÷1,3, düşükse ×1,3 olur (`MODEL.counters.pressTempo`). Yüksek tempolu takım yoğun pres yapan rakibe karşı kendi yarısından ya da orta sahadan ileri oynayınca, önde yakalanan rakibe karşı atak kontraya dönebilir: olasılık 0,03 × tempo fazlası × pres fazlası, pres yorgunlukla azalır (`MODEL.counters.tempoBreak`; tempo 5 ile taze pres 5'e karşı ileri pas başına %12).
  - **Alçak bloğa karşı sabır:** Rakip ne kadar derinde bekliyorsa (savunma hattı ve oyun anlayışı dengenin ne kadar altındaysa; hat 1 ve anlayış 1 tam derin), son üçte bire pasın başarı oranı tempo dengeden her puan düşükse ×(1 + 0,2 × derinlik), yüksekse ÷(1 + 0,2 × derinlik) (`MODEL.counters.tempoBlock`).
  - **Kondisyon:** Tempo dengeden her puan yüksekse kondisyon kaybı ×1,05, düşükse ÷1,05 (`MODEL.condition.tempo`). Maç sonu ortalama kondisyon tempo 1'de 71,5, 3'te 69,0, 5'te 65,9.
  - Yüksek tempodaki genel pas isabeti cezası azaldı (`MODEL.pass.tempo` 0,05 → 0,03). Kısa aksiyon süresi aynı kaldı: yüksek tempo daha çok atak demek (maç başı toplam şut tempo 1'de 23,9, 5'te 26,5); bu güçlü takımın işine yarar.
  - Ölçüm (14 rakip tipi × 1500 maç, seçen takımın maç başı puan farkı): tempo 5 yoğun prese karşı +0,08 (pres 5), +0,09 (kısa pas hakimiyet, pres 4), +0,15 (pres + yüksek hat); derin bloğa −0,13, alçak bloğa −0,09; zayıf rakibe +0,07, güçlü rakibe −0,04; ortalama +0,02. Tempo 1 derin bloğa +0,11, alçak bloğa +0,04; yoğun prese −0,09 (pres 5), −0,06 (pres + yüksek hat), −0,05 (kısa pas hakimiyet); ortalama −0,01. Taktik tipleri tablosunda ortalamalar değişmedi (1,36–1,41); karşılıklar sertleşti: pres + yüksek hat kısa pas hakimiyetine (tempo 2) karşı 1,51 → 1,65, derin blok pres + yüksek hatta (tempo 4) karşı 1,39 → 1,51, kısa pas hakimiyet derin bloğa karşı 1,50 → 1,58.
  - Dengeli tempo (3) oynayan takımın maçı birebir aynıdır; botlar etkilenmez. TODO(design): katsayılar öneridir.
- **Tuzak talimatlara karşılık (kullanıcı isteği, 2026-12-18, motor 0.47.0):** Taktik dengesi yeniden denetiminde (motor 0.45.0) üç seçenek tablodaki güçlü durumunda bile kazandırmıyor, seçeni yalnızca kaybettiriyordu: kısa oyun kurulumu (dengi rakibe −0,07, pres yapmayan rakibe +0,01, yoğun prese −0,10), çizgiye in (nötr rakibe −0,04, çalımcı kanatlarla −0,05) ve oyuncuya daha çok pas (forvetlere −0,06, pasör orta sahaya 0,00). Her birine güçlü durumunda bir karşılık verildi, bedeli kaldı (seçen takımın maç başı puan farkı, aynı tohumla seçenekli ve seçeneksiz):
  - **Kısa kurulum topu daha az kaybeder:** Kısa kurulum kalecinin uzun topunu keser, karşılığında yalnızca rakibin presine göre bir çarpan alıyordu. Artık kendi savunma üçlüsünde (bant 0–1) pas ve top kontrolünün başarı oranı presten bağımsız ×1,2 (`MODEL.options.buildBase`); rakibin presi dengeden her puan düşükse ×1,25, yüksekse ÷1,25 (`MODEL.options.buildPress` 0,18 → 0,25). Pres 5'e karşı toplam ×0,8, pres 1'e karşı ×1,8. Ölçüm (3000 maç): pres yapmayan rakip (pres 1) +0,16, nötr −0,03, yoğun pres (5) −0,03.
  - **Çizgiye in geri çevirir:** Çizgiden (son bant) yapılan isabetli orta artık çoğu zaman geri çevrimdir: ceza sahasına koşan arkadaş ayakla ve iyi pozisyondan vurur (önce hepsi kafa vuruşuna giden ortaydı). Olasılık %35'tir ve ortayı yapanın çalım becerisine bağlıdır (puan başına k 0,4; çalım becerisi 10 olan kanatta %35, 13'te %77, 7'de %16; `MODEL.playStyle.bylineCutback`, `bylineSkill`). Çizgiye inmek zaman alır: rakip ne kadar derinde bekliyorsa (savunma hattı ve oyun anlayışı dengenin ne kadar altındaysa; hat 1 ve anlayış 1 tam derin) geri çevrim o kadar kesilir, tam derin blokta hiç olmaz (`bylineBlock` 1); çizgiden ortanın isabet bonusu (+%20) derinlik yarıyı geçince cezaya döner, tam derin blokta ÷1,2 (`bylineOddsBlock` 2). Ölçüm (3000 maç): nötr (açık savunma) +0,06, derin blok −0,04; çalımcı kanatlarla (+4 çalım ve hız) attığı gol maç başı +0,09, çalımı zayıf kanatlarla (−4) 0,00 (puan +0,05 ve +0,03; puan farkı gürültü içinde).
  - **Daha çok pas vizyona bağlı:** Oyuncunun pas başarısı vizyonuna duyarlıdır (ortalamadan her puan için k 0,1; serbest dolaşla aynı; `passMoreSkill`). Hücum bandından ceza sahasına isabetli pası pozisyonu bir kademe iyileştirir (normal → iyi, iyi → net): olasılık vizyonun 10'un üstündeki her 5 puanı için %80 (vizyon 12'de %32, 15'te %80, 16 ve üstünde her zaman; `passMoreCreate`). Vizyonu ortalama ve altındaki oyuncuda bu kazanç yoktur, bedel aynıdır: daha az şut (×0,7). Ölçüm (2500 maç): pasör orta saha (+4 vizyon ve pas) +0,09, pasör yıldız +0,06, sıradan orta saha 0,00, golcü yıldız −0,04, forvetler −0,01.
  - Talimat seçmeyen takımların maçı birebir aynıdır. Talimatlar üst üste binince her rakibi yenen bir taktik çıkmaz: birleşik taktiğe (serbest çalım, hedef forvet, hemen ileri, ceza sahasına gir, ofsayt tuzağı, sert oyun) çizgiye in ve kısa kurulum eklenince nötr rakibe +0,07 → +0,13 (çizgiye inin açık savunmaya karşı kazancı kadar), derin blok + kontraya +0,03 → +0,03, pres + yüksek hatta +0,10 → +0,09 (2000 maç, gürültü ±0,05). TODO(design): katsayılar öneridir (Hamıbıra onayı bekler).
- **Hedef forvete bedel (kullanıcı isteği, 2026-12-18, motor 0.49.0):** Birleşik taktik (serbest çalım, hedef forvet, hemen ileri, ceza sahasına gir, ofsayt tuzağı, sert oyun) 15 rakip tipine karşı ortalama +0,08 puan kazandırıyordu (motor 0.48.1, başlangıç kadroları, rakip başına 1200 maç; 12 rakipte artı, en kötü −0,05). Kazancın çoğu hedef forvettendi: tek başına ortalama +0,05 (10 rakipte artı; 0.47.0 ölçümünde 13); diğer beş parça −0,00 ile +0,02. Sebep kıyastı: hedef forvetin (takımın en iyi kafacısı) kafa gücü rakip savunmanın bölgedeki ortalamasıyla karşılaştırılıyordu; hedef forvet her zaman ~1,5–1,9 puan önde başlıyor, tahmin edilebilirlik cezası (÷1,3) bunu karşılamıyordu. Artık hedef forveti rakibin sahadaki **havada en güçlü stoperi** karşılar: uzun topta ve ortada kafa gücü farkı onunla ölçülür (sahada stoperi kalmayan rakipte bölgenin savunma ortalamasıyla). Hedef forvet, rakibin en iyi stoperinden havada güçlüyse kazandırır. Katsayılar değişmedi (fark puanı başına k 0,15, tahmin edilebilirlik ÷1,3). Ölçüm (seçen takımın maç başı puan farkı): kafası iyi forvetlerle (+5 hava) +0,13, nötr rakibe −0,06, kafası iyi stoperlere (+4) −0,13 (dengeli kadrolar, 3000 maç); başlangıç kadrolarında 15 rakip tipine ortalama +0,05 → −0,03 (en iyisi yüksek hatta +0,05, en kötüsü derin blok + havada güçlü stoperlere −0,11). Birleşik taktik 15 rakip tipine ortalama +0,08 → +0,01 (artıda kaldığı rakip 12 → 9; en kötü −0,05 → −0,10, derin blok + havada güçlü stoperler; en iyi geniş + orta ve zayıf rakibe +0,09; aynı tohumla önce ve sonra). Talimat seçmeyen takımların maçı birebir aynıdır. TODO(design): kural öneridir (Hamıbıra onayı bekler).
- Hiçbir ayrıntılı talimat her rakibe karşı üstün olmamalı; her birinin bedeli yukarıdaki tablodadır.

**Ek taktik seçenekleri (Hamıbıra kararı, 2026-12-01):** Ayrıntılı talimatların (yukarıdaki 7 talimat) üstüne 25 seçenek daha eklenir; kurallar aynıdır: her seçeneğin güçlü olduğu bir durum ve bir bedeli vardır, varsayılanı nötrdür (hiç dokunmayan kulüp dezavantajlı olmaz), etkisi orta büyüklüktedir ve `settings` ile ayarlanır. Her seçenek eklenirken taktik tipleri arası bedel ölçümü yapılır. Oyuncu modelinde ayak bilgisi olmadığı için "zayıf ayağına zorla" gibi seçenekler yoktur.

Seçenekler üç pakette gelir: **paket 1**, ayrıntılı talimatların motordaki etkileriyle birlikte ilk test sezonundan önce; **paket 2** test sezonundan sonra; **paket 3** daha sonra.

| Paket | Grup      | Seçenek                                                             | Güçlü olduğu durum                                                                      | Bedeli                                                                                                |
| ----- | --------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 1     | Geçiş     | Top kaybedince: hemen bas / yerine dön                              | Bas: tekniği zayıf rakip; dön: yüksek hatla oynarken hızlı, "hemen ileri" oynayan rakip | Bas: kondisyon erir, pres kırılırsa açık kalınır; dön: sabırlı, kısa pas oynayan rakip rahat kurar    |
| 1     | Hücum     | Son bölge: orta aç / araya pas / ceza sahasına gir                  | Orta: hava hakimiyeti; ara pası: yüksek hat; içeri girmek: geniş savunan rakip          | Orta: uzun stopere çarpar; ara pası: derin blokta kaybolur; içeri girmek: dar savunan rakipte sıkışır |
| 1     | Plan      | Rakip analizi: rakibin son maçlardaki dizilim ve eğilimleri         | Rakibe göre plan kurmanın temeli                                                        | Yok (bilgi); maç girdileri maçtan sonra zaten açık                                                    |
| 2     | Duran top | Korner: yakın direk / uzak direk / kısa / ceza yayı                 | Hava: uzun oyuncular; kısa: teknik takım                                                | Kısa: gol şansı düşer                                                                                 |
| 2     | Duran top | Korner savunması: alan / adam; ileride adam bırak                   | İleride adam: kontra golü                                                               | Sahada bir eksik savunulur                                                                            |
| 2     | Duran top | Serbest vuruş: direkt şut / orta                                    | Şut: iyi vurucu                                                                         | Baraja çarpar, top kaybı                                                                              |
| 2     | Duran top | Vurucular (penaltı, serbest vuruş, korner) ve kaptan                | Doğru oyuncu doğru işte                                                                 | Yok (seçim)                                                                                           |
| 2     | Maç içi   | Yeni senaryolar: 10 kişi kalınca, son 15 dakika, erken gol yiyince  | Duruma hazır plan                                                                       | Yok (seçim)                                                                                           |
| 2     | Maç içi   | Senaryoda formasyon değişikliği                                     | Gerideyken hücum formasyonu                                                             | Taktik uyumu kaybı                                                                                    |
| 2     | Plan      | Yeni formasyonlar: 4-1-4-1, 4-4-1-1, 3-4-3, 5-4-1, 4-3-1-2, 4-2-2-2 | Kadroya uygun dizilim                                                                   | Yok (seçim)                                                                                           |
| 3     | Hücum     | Şut tercihi: gördüğün yerde vur / sabırlı                           | Vur: iyi şutçular, kalabalık savunma                                                    | Düşük xG'li çok şut, top kaybı                                                                        |
| 3     | Hücum     | Orta tipi: erken / çizgiye in / yerden kes                          | Erken: hızlı forvet; çizgiye in: çalımcı kanat, açık savunma; yerden: kısa forvet       | Erken orta isabetsiz; çizgiye inmek zaman alır, derin blok geri çevrimi keser                         |
| 3     | Hücum     | Bek bindirmesi: bindir / içe kat et / yerinde kal                   | Dar savunan rakip                                                                       | Arkada kontra boşluğu                                                                                 |
| 3     | Hücum     | Hedef forvete oyna                                                  | Rakibin stoperinden güçlü, uzun forvet                                                  | Tek kanala bağlı kalınır; havada güçlü stoper karşılar                                                |
| 3     | Hücum     | Çalım: serbest / az                                                 | Çalımcı kanatlar, yavaş bekler                                                          | Top kaybı ve kontra                                                                                   |
| 3     | Savunma   | Pres yönü: içe zorla / kanada zorla                                 | İçe: zayıf orta saha; kanada: zayıf kanatlar                                            | Yanlış yön rakibin gücüne oynatır                                                                     |
| 3     | Savunma   | Savunma genişliği: dar / geniş                                      | Dar: merkezden oynayan rakip                                                            | Dar: ortalara açık; geniş: ara pası yer                                                               |
| 3     | Savunma   | Ortayı engelle / içeri davet et                                     | Engelle: hava gücü yüksek rakip. Davet: havada güçlü savunma, merkezden oynayan rakip   | Engelle: bekler yorulur, çalımla geçilir. Davet: hava gücü yüksek rakip                               |
| 3     | Savunma   | Bir rakibe çift markaj                                              | Çok güçlü tek oyuncu                                                                    | Başka bir rakip boş kalır                                                                             |
| 3     | Geçiş     | Kaleci dağıtımı: hızlı çıkar / yavaşlat                             | Hızlı: öne çıkmış rakip                                                                 | Hatalı çıkış, kondisyon                                                                               |
| 3     | Geçiş     | Zaman geçir                                                         | Öndeyken son dakikalar                                                                  | Sarı kart, hücum durur                                                                                |
| 3     | Oyuncu    | Kendi oyuncuna: ileri çık / yerinde kal                             | İleri çık: hücumcu bek, gol atan orta saha. Yerinde kal: hemen ileri oynayan rakip      | İleri çık: arkasında boşluk, ortası ya da şutu zayıf oyuncu. Yerinde kal: hücuma katkı azalır         |
| 3     | Oyuncu    | Kendi oyuncuna: daha çok şut / daha çok pas                         | Oyuncunun güçlü yanı (pas: vizyon)                                                      | Zayıf yanını kullanmaz olur                                                                           |
| 3     | Oyuncu    | Kendi oyuncuna: serbest dolaş                                       | Yaratıcı yıldız                                                                         | Takım düzeni bozulur                                                                                  |
| 3     | Oyuncu    | Rakip oyuncuya: sert gir / pres yap                                 | Kondisyonu ya da soğukkanlılığı zayıf rakip                                             | Kart; pres yapan yorulur                                                                              |

**Paket 1 ayrıntıları (Halit kararı, 2026-12-01):**

- **Top kaybedince:** **Dengeli** (varsayılan) / Hemen bas / Yerine dön.
- **Son bölge:** **Karışık** (varsayılan) / Orta aç / Araya pas / Ceza sahasına gir.
- Bu iki seçenek de diğer ayrıntılı talimatlar gibi maçtan önce gizlidir ve senaryolarda ayrıca seçilebilir.
- **Rakip analizi:** Taktik ekranında sıradaki rakibin **son 3 oynanmış maçı** gösterilir: her maçta rakibin formasyonu, skor ve maçtaki takım talimatları ile ayrıntılı talimatları. Altında kısa bir özet (en sık formasyon, hep aynı kalan talimatlar). Bunlar maçtan sonra doğrulama için zaten açıklanan girdiden gelir; maçtan önceki gizlilik bozulmaz. Yalnızca kulübün sahibi kendi sıradaki rakibinin analizini görür.

**Paket 2 ayrıntıları (Halit kararı, 2026-12-02; paket ilk test sezonundan önceye alındı):**

- **Korner:** **Karışık** (varsayılan) / Yakın direk / Uzak direk / Kısa / Ceza yayı.
- **Korner savunması:** **Karışık** (varsayılan) / Alan / Adam. Ayrıca **ileride adam bırak:** **Hayır** (varsayılan) / Evet.
- **Serbest vuruş:** **Karışık** (varsayılan) / Direkt şut / Orta.
- Bu üç duran top talimatı da diğer ayrıntılı talimatlar gibi maçtan önce gizlidir ve senaryolarda ayrıca seçilebilir.
- **Vurucular ve kaptan:** Penaltıcı, serbest vuruşçu, kornerci ve kaptan ilk 11'den seçilir. Seçilmezse ya da seçilen oyuncu sahada değilse motor seçer. **Kaptan (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Kaptan sahadayken takımı gol yediğinde moral düşüşü azalır. Azalma kaptanın soğukkanlılık ve karar verme ortalamasına bağlıdır: 10 ve altında %0, 20'de %100 (düşüş hiç olmaz), arası doğrusal (`engine.captain.maxRelief`). Ekranda görünen değerler geçerlidir: form, yorgunluk ve rakibin gücü bu oranı değiştirmez. Önce 20'de %40'tı ve etkisi ölçülemiyordu (maç başına +0,003 puan); kullanıcı isteğiyle (2026-12-08, motor 0.33.0) maç içi moralle birlikte büyütüldü. Ölçüm (eşit takımlar, 8000 maç): ortalaması 20 olan kaptan, etkisi olmayan kaptana (10 ve altı) göre maç başına +0,04 puan getirir; ortalaması 15 olan bunun yarısını. Kaptan oyundan çıkarsa (değişiklik, kırmızı kart, sakatlık) etki biter; yeni kaptan atanmaz. Başka etkisi yoktur.
- **Yeni senaryolar:** Her birinin kendi talimatları ve oyuncu değişiklikleri olur. Aynı anda birden çok senaryo uyarsa öncelik: **10 kişi kalınca** > **son 15 dakika** > **erken gol yiyince** > geride kalırsak / öne geçersek.
  - **10 kişi kalınca:** Kırmızı kartla 10 (ya da daha az) kişi kalınca, maç sonuna kadar.
  - **Son 15 dakika:** 75. dakikadan sonra, skor berabereyken.
  - **Erken gol yiyince:** İlk 20 dakikada gol yenip geride kalınca, 45. dakikaya kadar; sonra "geride kalırsak" senaryosu devralır.
- **Senaryoda formasyon değişikliği:** Her senaryoya isteğe bağlı bir formasyon seçilir. Oyuncular yeni formasyonda mevkiye göre kendiliğinden yerleşir, kullanıcı elle düzeltebilir. Bedeli taktik uyumu kaybıdır (yeni formasyona alışık olmamak).
- **Yeni formasyonlar:** 4-1-4-1, 4-4-1-1, 3-4-3, 5-4-1, 4-3-1-2, 4-2-2-2.

**Paket 3 ayrıntıları (Halit kararı, 2026-12-03):**

- **Takım talimatları:** Diğer ayrıntılı talimatlar gibi maçtan önce gizlidir ve senaryolarda ayrıca seçilebilir.
  - **Şut tercihi:** **Dengeli** (varsayılan) / Gördüğün yerde vur / Sabırlı.
  - **Orta tipi:** **Karışık** (varsayılan) / Erken / Çizgiye in / Yerden kes.
  - **Bek bindirmesi:** **Dengeli** (varsayılan) / Bindir / İçe kat et / Yerinde kal. Sahada bek (sol bek ya da sağ bek yuvası) yoksa etkisizdir: beksiz dizilişte (3-5-2, 3-4-3) ya da iki bek de atıldıysa ne fayda ne bedel getirir (motor 0.33.0; önce beksiz dizilişte de kanat oranı ve kontra açığı işliyordu).
  - **Hedef forvete oyna:** **Hayır** (varsayılan) / Evet. Hedef forvet ilk 11'deki forvetlerden seçilir; seçilmezse motor en iyi kafa vuran forveti alır. Hedef forveti rakibin sahadaki havada en güçlü stoperi karşılar (motor 0.49.0; bkz. Ayrıntılı talimatlar › Hedef forvete bedel).
  - **Çalım:** **Dengeli** (varsayılan) / Serbest / Az.
  - **Pres yönü:** **Dengeli** (varsayılan) / İçe zorla / Kanada zorla.
  - **Savunma genişliği:** **Normal** (varsayılan) / Dar / Geniş.
  - **Ortaya karşı:** **Normal** (varsayılan) / Ortayı engelle / İçeri davet et.
  - **Kaleci dağıtımı:** **Dengeli** (varsayılan) / Hızlı çıkar / Yavaşlat.
  - **Zaman geçir:** **Hayır** (varsayılan) / Evet. Yalnızca öndeyken etkilidir.
  - **Çift markaj:** **Yok** (varsayılan) / rakibin maç öncesi görünen ilk 11'inden 1 oyuncu. Yakın markajla aynı oyuncu seçilemez. Oyuncu maçta oynamıyorsa etkisi olmaz. İki markajcı işi paylaşır (kullanıcı isteği, 2026-12-08, motor 0.31.0): her biri kendi bölgesini ve hücumu yakın markajcıdan daha az bırakır, ikisinin toplam bıraktığı boşluk yine de tek markajcınınkinden büyüktür. Önce ikisi de yakın markajcı kadar bırakıyordu ve çift markaj yıldıza karşı bile zarardaydı. Ölçülen etki (maç başına puan): çok güçlü bir forvete karşı +0,11 (yakın markaj +0,05), eşit bir forvete karşı 0 (iki oyuncu daha çok yorulur).
- **Kendi oyuncularına talimat:** İlk 11'deki her oyuncuya (kaleci hariç) ayrı verilir, sayı sınırı yok. Senaryoya göre değişmez; oyuna sonradan giren oyuncu talimatsız oynar.
  - **Konum:** **Normal** (varsayılan) / İleri çık / Yerinde kal.
  - **Oyun tarzı:** **Normal** (varsayılan) / Daha çok şut / Daha çok pas.
  - **Serbest dolaş:** **Hayır** (varsayılan) / Evet. Takımda en fazla 1 oyuncu.
- **Rakip oyuncuya talimat:** Sert gir / Pres yap. Rakibin maç öncesi görünen ilk 11'inden en fazla 2 oyuncuya verilir; oyuncu maçta oynamıyorsa etkisi olmaz.
- Bu talimatların hepsi maçtan önce rakipten gizlidir.

**Maç öncesi görünürlük:** Maçtan önce rakibin dizilimi (formasyon ve ilk 11) görünür. Takım talimatları, roller ve senaryo taktikleri gizli kalır. Yaklaşan her maçın iki takımının dizilimi ligdeki herkese açıktır: maç ekranının maç önü bölümünde muhtemel 11 olarak görünür (kayıtlı taktik yoksa maçta oynayacak otomatik dizilim), maç kilitlenince kesinleşir; yedekler de gizlidir (kullanıcı kararı, 2026-12-08). Maç oynandıktan sonra doğrulama için maçın girdisi (taktikler dahil) açıklanır (bkz. Admin paneli ve güven › Doğrulanabilir maçlar).

**Taktik uyumu:** Yeni bir formasyona geçen takım birkaç maç verim kaybeder. Bu süreyi antrenörün taktik bilgisi belirler.

**Benimseme oranı (kullanıcı isteği, 2026-12-10):** Taktik ekranında her formasyonun altında takımın onu ne kadar benimsediği yüzde olarak yazar; seçili formasyon için (sahanın altında) bir çubuk, o formasyonla oynanırsa sıradaki maçtaki verim kaybı ve tam alışmak için kalan maç sayısı görünür. Senaryo formasyonu seçiminde de yüzde yazar. Oran, maçın kilidindeki taktik uyumu hesabıyla aynıdır: alışmak için gereken maçların kaçında son 10 resmi maçta o formasyon oynandıysa (örneğin 3 maçta alışan takım bir kez oynadıysa %33). Hiç resmi maçı olmayan takımda bütün formasyonlar %100'dür.

**Maç içi dinamikler:** Kondisyon düşüşü (yaşla ve presle hızlanır), moral (gol yiyince ya da atınca değişir), kart, sakatlık, sabit ev sahibi avantajı.

**Maç içi moral (kullanıcı isteği, 2026-12-08, motor 0.33.0; sayılar Hamıbıra onayı, 2026-12-09):** Gol atan takımın morali yükselir (+0,10), yiyenin düşer (−0,35; kaptan düşüşü azaltır). İki takımın moral farkı bütün başarı oranlarına çarpan olur: gol yiyen kaptansız takıma karşı rakibin oranları yaklaşık %7 artar (ev sahibi avantajı kadar). Moral dakikada %4 söner; etkinin yarısı yaklaşık 17 dakikada geçer. Maçlar arasına taşınmaz. Önceki sayılarla (düşüş 0,15, sönme %2) etki en çok %1,5'ti ve ölçülemiyordu. Ölçüm (eşit takımlar, 8000 maç): gol ortalaması 2,53 (değişmedi), beraberlik %26,0 → %25,2, ilk golü yiyen takımın kaybetmeme oranı %30,1 → %29,3.

**Yorgunluk (kullanıcı isteği, 2026-12-08, motor 0.34.0; sayılar Hamıbıra onayı, 2026-12-09):** Kondisyonu 85'in altına inen oyuncunun özellikleri düşmeye başlar; fiziksel özellikler (hız, güç, çeviklik) diğerlerinin iki katı hızla düşer. Ortalama oyuncu 85'e yaklaşık 42. dakikada iner ve maçı 70 civarında bitirir: 90. dakikada fiziksel özellikleri yaklaşık %10, diğerleri %5 düşüktür. Kondisyon özelliğinin her puanı yorulmayı yaklaşık %8 yavaşlatır. Önceki sayılarla (eşik 75, kayıp en çok %35 / %15, kondisyon özelliği %6) yorgunluk ölçülemiyordu: maça 88 kondisyonla başlamak hiçbir şey değiştirmiyordu, yani iki gün arayla oynayan takımın oyuncu dinlendirmesi için bir neden yoktu. Ölçüm (eşit takımlar, 2000 maç, takımın tamamı yorgun başlarsa): 88 kondisyonla başlamak maç başına −0,10 puan (önce 0), 75 ile başlamak −0,30 puan (önce −0,11).

**Özellikler maçta (MY denetimi, 2026-12-08, motor 0.34.0; sayılar Hamıbıra onayı, 2026-12-09):** Denetimde bazı görünen özelliklerin maçta hiç ya da neredeyse hiç işe yaramadığı görüldü: çalışkanlık (etkisi sıfırdı), çeviklik, hız (yalnızca kontrada sayılıyordu), kalecinin çıkışları ve kalecide çeviklik, karar verme, soğukkanlılık. MY bu özellikleri saydığı için MY'si yüksek görünen oyuncu maçta o kadar iyi olmayabiliyordu. Artık her birinin maçta bir işi var:

- **Çalışkanlık (topsuz oyun):** Savunmada pas yollarını kapatır (rakibin ceza sahası dışındaki pasları zorlaşır), top alan rakibe çabuk basar (ilk dokunuşta top kaybı artar), top kaybedilince geri koşar (rakibin kontrası zayıflar) ve yoğun presin kazancını büyütür. Hücumda boşa kaçan oyuncu pas almayı kolaylaştırır.
- **Hız:** Kanada atılan ileri pasta pası alan ile onu karşılayan oyuncuların hız farkı sayılır. Driblingde hız farkı kanatta çok, ortada az etkilidir. Savunma arkasına koşu dengeli savunma hattına karşı da (yüksek hatta göre daha az) işler. Kontradaki etkisi aynıdır.
- **Çeviklik:** Driblingde ve baskı altında top almada sayılır; kalecide şut kurtarmaya katkı verir.
- **Kaleci:** Çıkışlar ve karar verme ortalara ve kornerlere çıkışı, savunma arkasına atılan topları süpürmeyi (yüksek savunma hattının sigortası) ve karşı karşıya pozisyonları belirler. Soğukkanlılık karşı karşıya pozisyonda, penaltıda ve kaleci hatasında sayılır. Çeviklik şut kurtarmaya eklenir.
- Yeni etkiler toplam güç farkını büyütmedi: ilk 11'inin bütün özellikleri 1 puan iyi olan takım maç başına +0,77 puan alır (önce +0,76). Gol ortalamasını korumak için açık oyun şut çarpanı 0,89 → 0,91 oldu.
- MY ağırlıkları 0.34.0'da değişmedi; maçtaki etkiye göre yeniden hesaplandı (aşağıda, motor 0.35.0).

**Savunma okuması, orta ve ikili mücadele (MY denetimi, 2026-12-08, motor 0.35.0; sayılar Hamıbıra onayı, 2026-12-09):** Mevkiye göre ölçümde üç şey daha çıktı: bölge savunması yalnızca pozisyon almaya bakıyordu (müdahale stoperde bile az etkiliydi, pozisyon alma ise her mevkide en önemli özellikti), orta özelliği kanat oyuncusunda bile neredeyse etkisizdi ve ikili mücadelede beceri az sayılıyordu.

- **Savunma okuması:** Rakibin pasını kesme, şuta baskı ve blok artık tek özelliğe değil bir bileşime bakar. Takımın kendi yarı sahasında pozisyon alma ve müdahale eşit, karar verme yarısı kadar sayılır. Rakip yarı sahada (önde baskı) müdahale sayılmaz: çalışkanlık iki pay, pozisyon alma, karar verme ve hız birer pay. Orta bantta ikisinin ortalaması.
- **Savunma görevi:** Bu okumada mevkilerin payı eşit değildir: stoper, bek ve ön libero tam; merkez orta saha 0,8; kanat orta saha 0,7; ofansif orta saha 0,5; kanat forvet 0,45; forvet 0,35. Orta sahada topa aynı uzaklıktaki forvetin okuması orta saha oyuncusununki kadar sayılmaz. Kimin araya girdiği ya da top kaptığı (olaylar, maç puanı) değişmez.
- **Düzey:** Okuma savunma görevi olanların özelliklerinden oluştuğu için düzeyi kadronun nasıl üretildiğine bağlıdır: yeni MY tablosuyla üretilen kadrolarda kendi yarı sahasında eskisinden yaklaşık 1,3 puan yüksek çıkar. Pas arası, şut baskısı, blok ve hücum yönü ortalama takıma göre yazıldığından, maç başında iki takımın banda göre okuma ortalaması sabit bir referansa çekilir (kendi kalesinden öne doğru 11,25 / 10,65 / 10,9 / 11,25 / 11,25; 0.34.2'deki ortalamalar) ve iki takıma aynı kayma uygulanır. Maç seviyesi kaymasının okumadaki karşılığıdır: takımlar arasındaki fark aynı kalır, eski ve yeni kadrolar aynı futbolu oynar. Bu yapılmadan önce yeni kadrolarda hücum yönü seçenekleri dengi rakibe karşı maç başına 0,1–0,2 puan kaybettiriyordu (önceki sürümde ~0).
- **Hücum yönü:** Seçilen koridorda "yalnız bırakma" etkisinin ölçüsü de bu referans düzeydir (önce sabit 10'du; ortalama okuma 11 dolayında olduğu için ortalama savunma "güçlü" sayılıyor, hücum yönü zayıf kanada karşı bile kazandırmıyordu). Ölçüm (1600 maç, xG farkı): dengi rakibe karşı sol −0,07, merkez −0,06, sağ −0,08 (puan farkı ~0; oyun tahmin edilebilir olur); rakibin o kanadındaki oyuncular 5 puan zayıfsa +0,05, 5 puan güçlüyse −0,13. Eski tabloyla üretilmiş kadrolarda dengi rakibe karşı −0,03…−0,07.
- **Orta:** Orta becerisinin isabete etkisi arttı (puan başına 0,08 → 0,13). Ayrıca isabetli ortadan gelen vuruşun xG'si ortayı yapanın becerisine bağlıdır (puan başına %6; ortalama ortacıda değişmez). Tek başına isabet yetmiyordu: iyi ortacı daha sık orta yapar ve orta verimsiz bir seçimdir, net etki sıfıra yakın kalıyordu. Ölçüm (kanat orta sahada, iki takım arasında 10 puan fark başına xG farkı): +0,04 → +0,07.
- **İkili mücadele:** Driblingde çalım atanla karşılayanın beceri farkı daha çok sayılır (puan başına 0,10 → 0,13).

**MY ağırlıkları (kullanıcı isteği, 2026-12-08, motor 0.35.0):** MY, mevkinin maçta gerçekten işe yarayan özelliklerini sayar. Eski tablo tasarımla yazılmıştı ve ölçümle uyuşmuyordu: merkez orta sahada MY'nin %27'si denetimde maça etkisi ölçülemeyen kondisyon ve çalışkanlıktı, maça en çok etki eden müdahale, kafa vuruşu ve pozisyon alma ise neredeyse hiç sayılmıyordu.

| Mevki                     | Ağırlıklar                                                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Kaleci (GK)               | refleks 6, top tutma 5, pozisyon 4, çıkışlar 3, çeviklik 3, karar verme 2, soğukkanlılık 2                                   |
| Stoper (CB)               | pozisyon alma 5, kafa vuruşu 5, müdahale 5, güç 3, hız 2, karar verme 2, pas 2                                               |
| Bek (LB / RB)             | müdahale 4, pozisyon alma 4, hız 3, pas 3, kafa vuruşu 2, orta 2, kondisyon 2, karar verme 2, oyun görüşü 2                  |
| Ön libero (DM)            | müdahale 5, pozisyon alma 4, karar verme 3, pas 3, çalışkanlık 2, kafa vuruşu 2, kondisyon 2, güç 2, hız 2                   |
| Merkez orta saha (CM)     | pas 4, müdahale 3, karar verme 3, oyun görüşü 2, top kontrolü 2, kafa vuruşu 2, pozisyon alma 2, çalışkanlık 2, hız 2, şut 2 |
| Ofansif orta saha (AM)    | pas 4, dribling 3, şut 3, oyun görüşü 3, soğukkanlılık 2, karar verme 2, müdahale 2, hız 2, top kontrolü 2, kafa vuruşu 2    |
| Kanat orta saha (LM / RM) | pas 5, hız 4, orta 4, dribling 3, müdahale 2, çalışkanlık 2, pozisyon alma 2, kafa vuruşu 2                                  |
| Kanat forvet (LW / RW)    | hız 5, dribling 5, şut 3, top kontrolü 3, soğukkanlılık 2, pas 2, orta 2, çeviklik 2                                         |
| Forvet (ST)               | kafa vuruşu 4, şut 4, soğukkanlılık 3, pozisyon alma 3, hız 3, güç 2, top kontrolü 2, dribling 2                             |

- **Ölçüm:** Her mevki ve özellik için iki takımın o mevkideki oyuncularının tek bir özelliği ters yönde 4 puan oynatılır ve aynı tohumlarla iki maç oynanır (1000 çift; kalecide 2000). Etki, iki takım arasındaki 10 puanlık fark başına xG farkıdır (kalecide gol farkı). Komut: `pnpm --filter @kagz/engine attributes`. Çıktı, özelliğin mevkideki payını tablodaki payıyla yan yana gösterir.
- **Kural (öneri; Hamıbıra onayı, 2026-12-09):** Bir özelliğin tablodaki payı %70 ölçülen etkisinden, %30 eski tasarım tablosundan gelir (mevkiler tanınır kalsın: kanatta orta ve dribling, ofansif orta sahada oyun görüşü). Etkisi gürültüden ayrışmayan (z < 2) özellik hiç girmez; payı %5'in altında kalan atılır; en çok 10 özellik; ağırlıklar toplamı yaklaşık 24 olan tam sayılardır. Tablonun ölçüme benzerliği (kosinüs) 0,77'den 0,91'e çıktı; tablonun çıkarıldığı ölçümden bağımsız ikinci bir ölçümde (son motorla) 0,76 → 0,89. Yalnızca ölçümle yazılsaydı 0,95 (ikinci ölçümde 0,92) olurdu ama mevkiler birbirine benzerdi.
- **Dikkat çekenler:** Kafa vuruşu bütün mevkilerde etkili (maç başına ~120 uzun top ve ~40 orta). Kondisyon orta sahada tek maçta ölçülemiyor (otomatik oyuncu değişikliği yorulanı çıkarıyor; değişiklik kapalıyken de küçük); değeri maçlar arası toparlanmadadır. Beklerde orta zayıf kalıyor (bek az orta yapıyor).
- **Üretim ve gelişim:** Yeni üretilen oyuncunun tablodaki özellikleri yüksek, diğerleri düşüktür; tek özelliğe yığılmasın diye üretimde 5'in üstündeki ağırlık 5 sayılır. Antrenmanda tablodaki özellikler tam, diğerleri ikincil payla gelişir (kural aynı, tablo yeni).
- **Mevcut oyuncular (geçiş):** Tablo değişince kayıtlı MY yeni ağırlıklarla yeniden hesaplandı; görünen özellikler ve maçtaki güç değişmedi. Gizli potansiyel aynı miktarda kaydırıldı (gelişim payı korunur, PO hiçbir zaman MY'nin altına inmez). Gelişim geçmişi de yeni ağırlıklarla yeniden hesaplandı. Eski tabloyla üretilmiş kadroda MY ortalama 2,5 düşer (ilk 11'de 3): merkez orta saha −6, kanat orta saha ve ofansif orta saha −5, bek −5, ön libero −2, kanat forvet −2, forvet −1, stoper ve kaleci aynı. Bütün kulüpler aynı ölçüde etkilenir (kadrolar arası fark 0,2 MY). Yeni üretilen oyuncuların özellik dağılımı yeni tabloya göredir. Transfer havuzu, lig başında eklenen botlar, sonradan kurulan kulüpler ve botlarda emekli olanın yerine gelen oyuncular ligdeki oyuncuların (yeniden hesaplanmış) MY'sine göre üretildiği için düşüşü kendiliğinden izler. Sabit sayıyla üretilenler (başlangıç kadrosu 68 ve taban 60, PO ortalaması 70 ve gençlerin potansiyeli, adminin eklediği botların güç seviyeleri 55–80) değiştirilmedi (Hamıbıra kararı, 2026-12-09): mevcut ligde yalnızca yeni gençler potansiyelde ortalama 2,5 yüksek gelir, lig birkaç sezonda tasarım düzeyine döner.
- **Denge:** Yeni tabloyla üretilen oyuncuların savunma özellikleri yükseldiği için açık oyun şut çarpanı 0,91 → 0,98 oldu: 4000 maçta 2,61 gol, %24,0 beraberlik. Eski tabloyla üretilmiş kadrolarla (mevcut ligler) aynı ayarda 2,75 gol, %24,3 beraberlik.
- **Taktikler iki kadro tipinde (ölçüm, xG farkı):** Eski tabloyla üretilmiş kadrolarda taktiklerin etkisi önceki sürümdeki gibidir: hedef forvet +0,14, yıldız forvete yakın markaj +0,09, çift markaj +0,16, yoğun pres +0,06. Yeni tabloyla üretilen kadrolarda stoperler savunmada daha baskındır; bu kadrolarda hedef forvetin (+0,01), yıldıza yakın markajın (+0,02) ve yoğun presin (0,00) kazancı küçülür, çift markaj (+0,11) aynı kalır. Motorun değil kadro profilinin sonucudur; sayılar değiştirilmedi (yeni kadrolar çoğalınca markaj ve hedef forvet sayıları yeniden ölçülecek; ROADMAP Notlar).

**Oyuncu durumu:** Oyuncu maça her zaman tam hazır girmez.

- **Maça giriş kondisyonu:** Son maçında yorulan oyuncu bir sonraki maça eksik kondisyonla başlayabilir. Toparlanma yaşa, kondisyon özelliğine ve antrenörün kondisyoner özelliğine bağlıdır.
  - **Toparlanma (Hamıbıra kararı, 2026-12-01; eğri Halit kararı, 2026-12-16):** Maçta oynayan oyuncu maçı bıraktığı andaki kondisyonla kalır ve sonraki maça kadar toparlanır. Toparlanma sabit değil, **eksikle orantılıdır**: ortalama oyuncu her gün kondisyon eksiğinin %50'sini kapatır (`condition.recoveryRate`; önce günde sabit 10, 30 ve 12 puan, sonra %23, %35 ve %40 denendi; %50 Halit kararı, 2026-12-18). Çok yorgun oyuncu hızlı, az yorgun yavaş toparlanır; hep oynayan oyuncunun kondisyonu düz bir çizgide düşmez, önce düşer sonra bir seviyeye oturur. 28 yaşından sonraki her yıl toparlanmayı %4 yavaşlatır (en fazla yarıya iner); kondisyon özelliği hızı ±%10 değiştirir (1 → −%10, 20 → +%10); antrenörün kondisyoner özelliği ±%20. Kondisyon özelliğinin asıl etkisi maç içindedir: 90 dakikada kondisyonu 20 olan oyuncu ~23, 10 olan ~32, 1 olan ~44 kaybeder (motor 0.39.0; önce 18 / 32 / 55). Oynamayan oyuncu dinlenir. **Dinlenme bonusu (kullanıcı isteği, 2026-12-17):** kulübünün resmî maçında (lig, kupa) oynamayan oyuncu, maç bitince o ana kadar toparlandığı kondisyonun üstüne düz **+30 puan** alır (en çok 100; `condition.restBonus`); dostluk maçı sayılmaz. Örneğin %70'teki oyuncu bir maç dinlenince en az %100'e çıkar. Pazartesi, Çarşamba, Cuma maçlarında (sezon ölçümü, 12 kulüp, antrenörsüz, %50 ile): hep oynayan oyuncu birkaç maçta ~%84'e iner ve orada kalır (en kötü onda biri ~%69); lig maçına 2 gün arayla ortalama ~%86, 3 gün arayla ~%90, aynı hafta kupa maçından sonra ~%78 girilir. %35 için yapılan tahmine göre (%50'yle birkaç puan yukarı kayar) kondisyonu 20 ve kondisyoneri iyi oyuncu ~%84–89'da kalır; kondisyonu 10, 32 yaşında ve yoğun pres yapan oyuncu ~%55–67'ye iner. Aynı hafta kupa maçı da oynayanın arası bir gündür. Sayılar `settings` › `condition.*` içindedir.
  - **Otomatik doldur (kullanıcı isteği, 2026-12-16):** Taktik ekranındaki "Otomatik doldur" oyuncuların sıradaki maça giriş kondisyonunu hesaba katar: oyuncunun yuvadaki gücü, o kondisyonla maçta yaşayacağı güç kaybı kadar düşük sayılır (maçın ortasındaki kondisyona göre, motorun yorgunluk kuralıyla; kaleci az yorulduğu için az etkilenir). Saha oyuncusu %85 girişte ~%7, %70'te ~%14, %60'ta ~%18 zayıf sayılır; tam kondisyonda kayıp yok denecek kadar azdır. Böylece yorgun oyuncunun yerine aynı mevkiden yakın güçte dinç bir oyuncu girer; yedek kulübesi de böyle sıralanır. Düğme yalnızca öneri verir. **Maçta da aynı kural geçerli (kullanıcı kararı, 2026-12-17):** taktiği kaydedilmemiş kulübün (botlar dahil) maçta oynayan otomatik dizilimi, maç saatindeki giriş kondisyonuyla aynı şekilde kurulur; yorgun oyuncu dinlenir. Maç önündeki muhtemel 11 ve taktik ekranındaki "maçta oynayacak" dizilim de bununla hesaplanır. Kayıtlı taktiğe dokunulmaz: menajerin seçtiği oyuncu yorgun da olsa oynar.
- **Günün formu:** Her oyuncunun her maç için bir formu vardır. Bir önceki maç günü bitince belirlenir ve o maça kadar değişmez; takım sahibi formu kadro ve taktik ekranında açıkça görür ve dizilimini buna göre kurabilir. Rakip göremez. Form sunucuda doğrulanabilir şekilde üretilir; admin dahil kimse değiştiremez. Etkisi küçüktür:

| Form        | Olasılık | Etki (o maç, tüm özellikler) |
| ----------- | -------- | ---------------------------- |
| ▲▲ Çok iyi  | %5       | +1                           |
| ▲ İyi       | %20      | +0,5                         |
| ● Normal    | %50      | 0                            |
| ▼ Kötü      | %20      | −0,5                         |
| ▼▼ Çok kötü | %5       | −1                           |

- ~~**Maçlar arası moral yok.** Galibiyet serisinden beslenen moral kazananı daha çok kazandırır (kartopu). Tek moral kaynağı basın toplantısıdır ve etkisi yalnızca o maç içindir.~~ **Değişti (kullanıcı isteği, 2026-12-10):** Oyuncunun morali artık maçtan maça taşınır (bkz. **Oyuncu morali**). Kartopu küçük etki (en çok ±0,5) ve her maçtan sonra normale dönüşle sınırlanır. Basın toplantısı morali aynen kalır ve yalnızca o maç içindir.
- **Basın toplantısı (Halit kararı, 2026-12-01):** Her lig maçından önce kulübe 3 soru gelir. Her soruya sakin, sert ya da trol bir hazır cevap seçilir; cevaplar taktik kilidine kadar verilebilir ve değiştirilemez. Cevaplanmayan soru 0 sayılır.

| Cevap | Puan                       |
| ----- | -------------------------- |
| Sakin | 0                          |
| Sert  | %70 ihtimalle +1, yoksa −1 |
| Trol  | %50 ihtimalle +1, yoksa −1 |

3 cevabın toplamı +2 ya da üstüyse **moral yüksek** (o maçta tüm oyunculara tüm özelliklerde +0,25), −2 ya da altıysa **moral düşük** (−0,25), arasıysa etkisiz. Etki bir sonraki maça taşınmaz. Moral yalnızca kulübün sahibine görünür; spiker cevapları haberleştirir ama puanı yazmaz. Sayılar `settings`'tedir.

**Oyuncu morali (kullanıcı isteği, 2026-12-10; motor 0.38.0):** Her oyuncunun bir morali vardır ve kulübün her resmî maçından (lig, kupa, play-off; dostluk ve Salı Turnuvası hariç) sonra son duruma göre değişir. Moral −10 ile +10 arası bir puandır, beş seviyede gösterilir:

| Moral      | Puan       | Etki (o maç, tüm özellikler) |
| ---------- | ---------- | ---------------------------- |
| Çok yüksek | +6 ve üstü | +0,5                         |
| Yüksek     | +2 ile +6  | +0,25                        |
| Normal     | −2 ile +2  | 0                            |
| Düşük      | −2 ile −6  | −0,25                        |
| Çok düşük  | −6 ve altı | −0,5                         |

- **Her resmî maçtan sonra**, sırayla:
  - Önce puanın **%35'i normale döner.** İyi giden takımın morali kendi kendine şişmez, kötü gidenin dibe çakılıp kalmaz (kartopu sınırı).
  - **Takım sonucu** (A takımdaki herkes; sakat ve kadro dışı dahil): galibiyet +2, mağlubiyet −2, beraberlik 0. Derbide ×1,5. Kupada eşitliği penaltılar bozarsa kazanan galibiyet, kaybeden mağlubiyet sayar.
  - **İlk 11'de oynadı:** +0,5.
  - **Süre istiyor** (bkz. Süre isteyen oyuncu): −1,5.
  - **Maç puanı** (oynadıysa): 7,5 ve üstü +1, 5,9 ve altı −1. İlk 11'in yaklaşık %12'si iyi, %10'u kötü puan alır.
  - **Sözleşmesi bitiyor:** sözleşmesinin son sezonundaki ve yenilenmemiş oyuncu −0,5 (yalnızca menajerli kulüpte; bot kulüp sezon sonunda kendiliğinden yeniler).
- **Kişilik:** Profesyonel bütün değişimleri yarı yarıya yaşar (istikrarlı), medya düşkünü iki katı (iniş çıkışlı), hırslı mağlubiyette ×1,5 düşer. Standart ve tembel etkilenmez. Normale dönüş herkeste aynıdır.
- **Maçta:** Moral maç kilitlenince girdiyle dondurulur. Seviyenin etkisi o maçta bütün özelliklere eklenir; basın toplantısı morali, kupa ateşi ve hırslının büyük maç artısıyla toplanır. Maç içinde gol atınca ya da yiyince değişen moral ayrıdır.
- **Görünürlük:** Moral yalnızca kulübün sahibine görünür: kadro ve taktik ekranında formun yanında bir yüz işareti, oyuncu kartında da son maçtaki değişim nedenleriyle (ör. "Galibiyet +2 · İlk 11'de oynadı +0,5 · Normale dönüş −1,4"). Rakip göremez. Maç oynandıktan sonra, günün formu gibi, doğrulama girdisinde yer alır.
- **Sezon sonu ve transfer:** Sezon kapanınca herkesin morali normale döner. Transferde moral olduğu gibi kalır. PAF oyuncularının morali değişmez.
- **Ölçüm (20 000 maçlık benzetim):** Ortalama etki güçlü takımın ilk 11'inde +0,25, orta takımda +0,09, dipteki takımda −0,12'dir. Süre isteyen oyuncu çoğunlukla düşük moralde kalır. Hep kazanan standart bir ilk 11 oyuncusunun puanı +7 civarında dengelenir; hep kaybeden yedek düşük moralde kalır, çok düşüğe inmez.
- Sayılar `settings` › `morale.effect`, `morale.levels`, `morale.changes`, `morale.personality` içindedir (değişim sayıları ölçümle seçildi).

**Nadir olaylar:** Şans, sık ve küçük sapmalar yerine seyrek ama büyük etkili anlarla da gelir. Bu olaylar oyuncunun özelliklerine bağlıdır, tamamen kör şans değildir.

| Olay               | Başlangıç sıklığı | Neye bağlı                   |
| ------------------ | ----------------- | ---------------------------- |
| Kendi kalesine gol | ~20 maçta 1       | Savunmacının soğukkanlılığı  |
| Kaleci hatası      | ~25 maçta 1       | Kalecinin top tutma özelliği |
| Penaltı            | Maç başına ~0,3   | Ceza sahası içindeki faul    |

**Sakatlık ve kart cezaları (Hamıbıra kararı, 2026-12-01):**

- **Sakatlık (zamanla; Halit kararı, 2026-12-06):** Sakatlık maç sayısıyla değil zamanla geçer. Motor sakatlığın ağırlığını yine 1–6 olarak belirler; sunucu bunu güne çevirir (`injury.days`, Halit kararı 2026-12-06): en çok 7 gün, uzun sakatlık nadir — %45 1 gün, %25 2 gün, %15 3 gün, %10 5 gün, %5 7 gün (Halit kararı 2026-12-13, haftada üç maç günüyle üçte bire indi; önce en çok 20 gün). Oyuncu bu ana kadar (`injuredUntil`) başlayan hiçbir maçta oynayamaz. Maçlar sık ya da seyrek oynansa da süre aynıdır; ekranda kalan gün (bir günden azsa saat) görünür. **Sakat oyuncu antrenman yapmaz:** sakat olduğu günlerin günlük gelişimi işlenmez ve özellik antrenmanı sakatlık bitene kadar bekler.
- **Kırmızı kart:** Direkt kırmızı 2 maç, ikinci sarıdan kırmızı 1 maç cezadır. İkinci sarıdan atılan oyuncunun o maçtaki sarıları birikime sayılmaz.
- **Sarı kart birikimi:** Sarı kartlar sezon boyunca birikir; 4. sarı kartta 1 maç ceza gelir ve sayaç sıfırlanır. Birikim yeni sezonda sıfırlanır; sakatlık ve ceza süreleri devreder.
- **Maç kadrosu:** Kadro dışı oyuncu taktik kilidinde dizilimden çıkarılır, yeri en uygun oyuncuyla doldurulur. Yedek kulübesi eksilmez (kullanıcı isteği, 2026-12-08): ilk 11'e geçen ya da oynayamayan yedeğin yeri, ilk 11'de ve kulübede olmayan en güçlü oyuncuyla dolar (kulübede kaleci kalmadıysa ve boşta kaleci varsa önce o); kulübe menajerin bıraktığı sayıyı geçmez. Aynı kural kadrodan çıkan oyuncuda (satış, kiralık bitişi, PAF'a iniş) kayıtlı taktiğe de uygulanır. 11 kişi çıkaramayan takım eksiğini PAF'tan tamamlar; o da yetmezse sakat oyuncu oynatılır (süresi azalmaz).
- **Yeniden oynatılan maç:** Admin bir maçı yeniden oynatırsa sonuç silinir; o maçta görülen kartlar, cezalar ve sakatlıklar geçerli kalır.
- Sakatlıklar ve cezalar herkese açıktır. Sayılar `settings` › `discipline.*`.

**Maç sonu raporu:** Skor, gol dakikaları, topa sahip olma, şutlar, xG zaman çizelgesi, oyuncu puanları, maçın oyuncusu ve maçın hikâyesini anlatan kısa bir metin.

- **Oynanmış maç raporla açılır (kullanıcı isteği, 2026-12-17):** Fikstürde, ana sayfada ya da başka bir yerde oynanmış bir maçın skoruna basınca 2D tekrar değil maç raporu açılır. Raporun başında skor ve gol dakikalarının altında iki düğme vardır: **Maç özetini izle** 3D maç özetini açar (bkz. 3D gol tekrarı › 3D maç özeti), **Tüm maçı izle** maçın tamamını 2D maç ekranında oynatır; 2D ekrandan **Maç raporuna dön** ile rapora geçilir. Sıra: önemli anlar, oyuncu puanları ve maçın oyuncusu, istatistikler, maçın yorumu, ardından kavga, oyuncu değişiklikleri, xG zaman çizelgesi, şut haritası ve ısı haritası. Belli bir saniyeyi açan bağlantılar (haftanın golü, "Kavgayı izle") doğrudan 2D tekrarı açar.
- **Önemli anlar:** Maç saatine göre goller (asist, penaltı, kendi kalesine ya da kaleci hatası yazar; golden sonraki skorla), kaçan penaltılar, büyük fırsatlar (3D özetteki gibi), sarı ve kırmızı kartlar (ikinci sarıdan kırmızı ayrıca yazar), sakatlıklar, kavga ve devre arası skoru. Spikerin o ana bağlı yorum satırı varsa anın altında yazar (bkz. Yapay zeka spiker).
- **Maçın yorumu:** Spikerin bu maç için yazdığı maç raporu haberi (başlık ve metin). Spiker kapalıysa ya da haber yazılmadıysa bölüm görünmez.

**Maç sonu puanları (kullanıcı isteği, 2026-12-05):** Canlı izlenen maç bitince ekran rapora geçer; oyuncu puanları ve maçın oyuncusu skorun hemen altında durur. Oyuncunun **sezon puan ortalaması** (bu sezon oynanmış lig, kupa ve play-off maçlarındaki puanlarının ortalaması, bir ondalık; puan aldığı maç sayısıyla) herkese açıktır ve kadroda, oyuncu kartında ve profilde görünür. Yayındaki maçın puanı sonuç açıklanmadan ortalamaya girmez. Puanın gelişime etkisi: bkz. Gelişim › **Günlük gelişim**.

**Puanın mevki dengesi (kullanıcı isteği, 2026-12-08, motor 0.32.0):** Oyuncu puanı (1–10) maçın olaylarından hesaplanır ve haftalık gelişime, sezon ortalamasına ve ödüllere girer; bu yüzden her mevkinin ortalaması birbirine yakın olmalıdır. Ölçümde (eşit takımlar, 800 maç) forvet 6,9, orta saha 6,7, kaleci 6,4, savunma 6,3, oyuna sonradan giren 6,1 çıkıyordu; maçın oyuncusu %52 forvet, %6 savunmacıydı. Düzeltme: savunmacının (stoper, bek) top kapması, araya girmesi ve bloğu daha değerli, forvetinki daha az değerli sayılır (savunmacının pozisyon alması olay listesinde görünmez); savunmacının gol yememesi daha değerli, yediği gol daha hafiftir; kalecinin kurtarışı ve gol yememesi biraz daha değerlidir; isabetli şut ve çalımın payı küçüldü. Maçın tamamını oynamayan oyuncunun (yedek, erken çıkan) oynamadığı süresi ortalama bir oyuncununki gibi sayılır; kırmızı kartla çıkana sayılmaz. Sonuç: forvet 6,8, orta saha 6,7, stoper 6,6, kaleci 6,6, bek 6,5, yedek 6,5; maçın oyuncusu %42 forvet, %27 orta saha, %16 kaleci, %15 savunmacı. Her mevkide daha iyi oyuncu daha yüksek puan alır. Ağırlıklar (`MODEL.ratings`) önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09).

**Taç (kullanıcı isteği, 2026-12-05):**

- Top yan çizgiden çıkınca taç olur; tacı topa son dokunan takımın rakibi atar. Sayı gerçek maçlardaki gibidir: maç başına iki takım toplam yaklaşık 40 taç.
- Top şöyle çıkar: kaçan pas ve uzun top (taç rakibin olur, top kaybı gibi), top kapmada top dışarı sekerse ve savunma ortayı ya da duran topu taca uzaklaştırırsa (taç topa sahip takımda kalır).
- Tacı o kanattaki oyunculardan biri atar (çoğunlukla bek ya da kanat). **Kısa taç** oyunu sürdürür; rakip ara sıra araya girer. Taç ölü toptur: taçtan kontra çıkmaz.
- **Uzun taç:** Rakip yarı sahanın hücum bölgesinde kazanılan taçta takımın en iyi uzun taç atanı topu ceza sahasına fırlatabilir; top korner ortası gibi kafa düellosuna gider. Uzun taç gücü kuvvet ağırlıklıdır: (3 × kuvvet + orta) / 4. Gücü yüksek oyuncu daha sık dener ve topu daha isabetli gönderir; takımda iyi uzun taç atan yoksa taç kısa kullanılır. Çizgiye ne kadar yakınsa o kadar sık denenir. Atan oyuncuyu motor seçer; taktik ekranında seçim yoktur.
- Atan oyuncu topu alır, kısa bir bekleyişten sonra atar (3D tekrarda taç hareketi; Halit kararı, 2026-12-05). Taçtan doğrudan gelen golde asist tacı atanındır; taç atışı oyuncu puanına pas olarak yazılmaz, uzun taçla kafaya ulaşan top orta gibi sayılır (Hamıbıra seçimi).
- 2D maç ekranında top çizgiye konur ve atan oyuncu çizgiye gelir; uzun taçta ceza sahası korner gibi dolar.
- **Aut (kullanıcı isteği, 2026-12-05):** Top atak yapan takımla kale çizgisinden çıkınca (auta giden şut) top çizgiyi geçip kalenin arkasında durur; motor aut olayını yazar. Kaleci topu kale alanına, topun çıktığı yana koyar; top birkaç saniye yerinde bekler, sonra kaleci oyunu pas ya da uzun topla başlatır (2D ekran ve 3D tekrar). Aut, auttan sonraki ölü top süresinin içindedir: maç saati, top sahipliği, skor ve istatistikler aut eklenmeden önceki hâliyle aynıdır. Devre ya da maç bitişine denk gelen auta giden şutta aut kullanılmaz.
- **Direk (kullanıcı isteği, 2026-12-07):** Kaçan şutların küçük bir kısmı yan direğe ya da üst direğe çarpar (maç başına iki takım toplam yaklaşık 0,7; kaçan şutun %5,5'i, bunların %40'ı üst direk; Hamıbıra seçimi, gerçek maç ortalaması). Top direkten auta gider, ardından aut kullanılır; dönen topa ikinci vuruş yoktur. Yalnızca anlatım ve görüntüdür: skor, istatistik ve sıradaki olaylar direk eklenmeden önceki hâliyle aynıdır. Anlatımda "DİREK!" / "ÜST DİREK!" satırı, 2D ekranda ve 3D tekrarda topun direğe çarpıp sekmesi (üst direkte top 2,44 m yüksekte); 3D maç özetinde direkten dönen şut, xG'si küçük olsa da büyük fırsat sayılır ve öne alınır.
- **Ofsayt (kullanıcı isteği, 2026-12-07):** Ofsayt tuzağı kurulmasa da maçta ofsayt olur. Arkaya atılan topların (hücum bölgesinden savunmanın arkasına ara pas ve hattın arkasına uzun top) **tutmayanlarının** bir bölümünde topa koşan oyuncu ofsaytta yakalanır; rakip oyuna serbest vuruşla başlar (ölü top: kontra çıkmaz). Sayı gerçek maçlardaki gibidir: maç başına iki takım toplam yaklaşık 3,5 (tutmayan ara pasın %9,5'i, tutmayan uzun topun %3,5'i; Hamıbıra seçimi, gerçek maç ortalaması). Rakibin savunma hattı yükseldikçe artar: kademe başına %20 (hat 5'te ×1,4, hat 1'de ×0,6). Ofsayt yalnızca zaten kaybedilecek toplardan seçilir, tutan pası kesmez; hücumun gol şansını değiştirmez. **Ofsayt tuzağı** talimatı ayrıdır ve bunun üstüne eklenir: tutacak pasları da keser, bozulursa forveti kaleciyle karşı karşıya bırakır. Maç raporunda **Ofsayt** istatistiği, anlatımda "Ofsayt!" satırı (ofsayta düşen oyuncuyla) vardır. Ofsaytın ölü top süresi yüzünden gol ortalaması 2,65'ten 2,60'a indi (10.000 maç; beraberlik %25,7, aynı); ikisi de hedef aralığında. Motor sürümü 0.27.0.
- **Uzatma dakikaları (kullanıcı isteği, 2026-12-07):** Devreler tam 45. ve 90. dakikada bitmez; hakem, oyunun durduğu süre kadar ekler ("45+2", "90+5"). Sayıları Hamıbıra seçti (gerçek maç ortalamasına göre):
  - **Duraklamalar:** gol 45 sn, oyuncu değişikliği 25 sn, sarı kart 30 sn, kırmızı kart 60 sn, sakatlık 75 sn, penaltı 40 sn, kavga 60 sn. Duraklama bir sonraki duran topta saatten düşer: o sürede oyun durur, kondisyon düşmez, topa sahip olma süresine yazılmaz.
  - **Eklenen süre:** Devrenin normal süresi dolunca o devrenin duraklamaları dakikaya yuvarlanır ve devrenin sonuna eklenir: en az 1 dakika, ilk yarıda en çok 5, ikinci yarıda en çok 10. Ortalama ilk yarı **+2**, ikinci yarı **+5** dakika (ölçüm: +2,2 / +4,7). Süre 45:00 ve 90:00'da duyurulur (maç olayı; anlatımda "İlk yarının sonuna 2 dakika eklendi").
  - **Oynanan süre değişmez:** Eklenen süre duraklamaların karşılığıdır. Gol, şut, pas ve yorgunluk eskisiyle aynıdır (10.000 maç: gol ortalaması 2,59, beraberlik %25,3; öncesi 2,60 ve %25,7).
  - **Saat:** İlk yarının eklenen süresinde saat "45+1", "45+2" diye sayar; ikinci yarı 45:00'ten başlar, sonunda "90+1"… Eklenen sürede atılan gol "45+2'" / "90+3'" diye yazılır; dakikaya bakan kurallarda (geç gol, puan, bahis) 45. / 90. dakikadan sayılır ve kendi devresine yazılır.
  - **Kupa uzatması** (2×15 dakika) ikinci yarının eklenen süresi bittikten sonra 91. dakikadan başlar; uzatmanın eklenen süresi yoktur.
  - **Canlı izleme:** 1x hızda eklenen her dakika 20 saniyedir; maç ortalama 32 dakika sürer (bkz. Maç izleme kuralları › Süre).
  - **Senaryolar ve değişiklikler:** Dakikalar maç saatine göredir. İlk yarının eklenen süresi 45. dakikadan sayılmaz: "erken gol yiyince" senaryosu devre düdüğüne kadar sürer, 46. dakikaya yazılan değişiklik ikinci yarıda yapılır.
  - **Canlı taktik değişikliği:** İlk yarının son yaklaşık 1,5 dakikasında ve eklenen süresinde kaydedilen değişiklik devre arasında devreye girer (hak harcamaz). İkinci yarının eklenen süresinde de değişiklik yapılabilir ("90+2. dakikada devreye girer"); maç bitimine yetişmeyecek değişiklik kabul edilmez.
  - Motor sürümü 0.28.0.

**Uygulama kuralları:**

- **Motoru kendimiz yazıyoruz.** Hazır motorlar (footballsim, Open Football, Openfoot Manager) sadece fikir kaynağı.
- **Deterministik:** Aynı kadro, taktik ve rastgelelik tohumu (seed) her zaman aynı sonucu verir.
- **Her olayda ve saniyede 2 kez oyuncu pozisyonları kaydedilir:** 2D maç ekranı ve ileride 3D gol tekrarı bu kayıttan çalışır.
- **Ayrı paket:** `packages/engine` sunucuya bağımlı değildir. Denge hedefi: maç başına yaklaşık 2,5–2,8 gol, %25 civarı beraberlik.
- Her golün bir zorluk puanı hesaplanır (düşük xG, mesafe, açı, öncesindeki çalımlar, vuruş tipi). Bu puan haftanın golü adaylarını belirler.
- **Vuruş tipi** (Halit kararı, 2026-12-04): her şutun tipi olaya yazılır: ayak, kafa, vole, rövaşata, serbest vuruş, penaltı. Havadan gelen topa (orta, korner, uzun top) vurulan şutların yaklaşık %15'i vole, %1'i rövaşata olur; gerisi kafa. Vole ve rövaşatayı tekniği ve çevikliği yüksek oyuncu daha sık dener. Vole biraz, rövaşata çok daha düşük gol olasılığıyla vurulur; atılırsa zorluk puanı yüksek olur (rövaşata en yükseği), haftanın golüne aday olur. Oranlar `settings`'ten okunur. 2D ve 3D tekrar vuruşu bu tipe göre gösterir.

## Maç ekranı, spiker ve sosyal özellikler

**Maç ekranı:** Yukarıdan bakılan 2D saha, oyuncular forma renginde numaralı noktalar. Yanında spiker anlatımı, topa sahip olma ve xG, kondisyon çubukları (%85 altı sarı; kadro, taktik ve maç ekranında aynı eşik, kullanıcı kararı 2026-12-17: oyuncu bu seviyenin altında güç kaybetmeye başlar), 5 dakikalık dilimlerle baskı grafiği, hız seçimi (1x, 2x) ve "Sonuca atla". Görsellik aşama aşama artar: önce noktalar, sonra olaydan olaya kayan akıcı hareket. Renkler: arka plan #0E141B, yüzey #17202A, kenarlık #243140, metin #E8EEF4, ikincil metin #93A4B5, ev sahibi #4C9AFF, deplasman #FF9F43. Fontlar: Inter ve Space Grotesk.

**Maç izleme kuralları:**

- **Kadrolar paneli (Halit isteği, 2026-12-06):** Canlı maçta ve tekrarda "Kadrolar" sekmesi iki takımın o an sahadaki oyuncularını mevki, güç (MY) ve kondisyonla (%85 altı sarı) listeler; rakibin dizilimi de buradan görülür.
- **Hareket gerçekçiliği (kullanıcı isteği, 2026-12-08):** 2D ve 3D'deki koşular gerçek maça benzer. Topla, pasla, presle, markajla ya da kontrayla işi olmayan oyuncu yerine jogla gider; topa yaklaştıkça ya da yerinden uzak düştükçe hızlanır. Bir saha oyuncusu maçta ortalama 10–12 km koşar, zamanın çoğunu yürüyüp jogla geçirir, sprint az olur. Savunan takım kompakt durur: blok ~30–38 m boyunda, ~35–42 m eninde; top rakip yarıda ilerledikçe savunma hattı öne çıkar. Topa en yakın oyuncu top yakınındaysa basar (pres yüksekse daha uzaktan ve depar atarak); pres düşükse rakip stoperler topu kendi yarısında rahat dolaştırır. Yoğun pres yoksa topa en yakın ikinci oyuncu basmaz, topla kale arasında pas yolunu kapatır. Kontrada yalnızca "hemen ileri" talimatında öndekiler depar atar. Pas, motorun seçtiği yere gider; sıradaki pasların alıcıları top gelmeden oraya koşmaya başlar, vuran oyuncu topun başına gelmeden vurmaz; havadaki pas alıcıya ulaşmadan yeniden vurulmaz (top havada yön değiştirmez). Takım topa sahipken topsuz koşular olur: pas veren orta saha ya da forvet ver-kaç için ileri boşluğa koşar; kanatta top arkadaşındayken o kanadın beki **Bek bindirmesi** talimatına göre çizgiden (Bindir) ya da iç koridordan (İçe kat et) bindirir, Dengeli'de zaman zaman, Yerinde kal'da hiç; forvetler zaman zaman ofsayt çizgisi boyunca çapraz koşar. Kanattan (köşeye yakın) serbest vuruşta da ceza sahası kornerdeki gibi dolar: savunma kalesinin ~10 m önünde çizgi tutar, hücum oyuncuları ofsayta düşmeden bu çizginin hemen önünde bekler. Şut, motorun şut noktasından çıkar; golde top çizgiyi geçip ağda durur. Golden sonra golü atan köşe bayrağına koşar, yakınındaki takım arkadaşları yanında toplanır; yenen takım santra yerine ağır ağır yürür, kalecisi topu ağdan almaya gider. Sevinç bitince top orta noktaya gider ve herkes santradan biraz önce yerinde olacak şekilde yürüyerek döner (Halit isteği, 2026-12-17). 3D tekrarda vuruş ve kafa hareketi topun ayaktan çıktığı ana, kalecinin uçuşu topun kaleciye vardığı (golde çizgiyi geçtiği) ana ve topun geldiği yana denk gelir; ağa giren top yere düşer; uzun top ve ortanın yüksekliği 2D'deki uçuşla aynıdır. Yalnızca görseldir: maçın sonucu ve olaylar değişmez.
- **Taktik ekranda seçilir (kullanıcı isteği, 2026-12-08):** 2D sahada takımın talimatları gözle okunur: yüksek savunma hattı derin hattan belirgin ileride durur (savunurken bütün blok, hücumda arka hat), hücumcu anlayışta takım ileride, defansif anlayışta geride yerleşir; kayma top kendi kalesine yaklaştıkça söner, hat topun gerisinde kalır. Top kendi yarı sahasında ya da orta sahada kazanılınca öndekiler "Top kazanınca" talimatına göre koşar (hemen ileri: belirgin, dengeli: biraz, topu tut: koşmaz). Adam adama markajda savunan her saha oyuncusu, en geridekinden başlayarak, yerine en yakın rakibi tutar ve onun kale tarafında yapışık durur; alan markajında yerinde kalır. Bunlar yalnızca görseldir: maçın sonucu ve olaylar değişmez (motor 0.30.2).
- **Oyuncuya dokununca özellikleri (kullanıcı isteği, 2026-12-05):** Canlı maçta ve tekrarda 2D sahada bir oyuncuya dokununca sahanın altında kısa bir kart açılır: forma numarası, adı, mevkisi, MY, mevkisinin dört anahtar özelliği, o dakikadaki kondisyonu ve sezon puan ortalaması; karttan profile gidilir. Özellikler herkese açık profilden gelir, gizli değer yoktur. Oyuncu oyundan çıkınca kart kapanır.
- **Canlı puan (kullanıcı isteği, 2026-12-05):** Canlı maçta ve tekrarda "Puanlar" panelinde iki takımın ilk 11'i ve oyuna giren yedekleri o ana kadarki maç puanıyla listelenir; dokunulan oyuncunun kartında da maç puanı görünür. Puan maç sonu formülüyle, yalnızca o ana kadar gösterilmiş olaylardan ve maç o an bitseymiş gibi hesaplanır (skor, galibiyet / mağlubiyet payı ve gol yememe süresi o ana göre). Maç sonundaki gibi 10 dakikadan az oynayanın puanı yoktur ("–"). Maç bitince puanlar rapordakiyle aynıdır. Yayındaki maçın puanı sezon ortalamasına yine sonuç açıklanınca girer.
- **Diğer maçlar ve canlı puan durumu (kullanıcı isteği, 2026-12-14):** Canlı maç ekranının "Skorlar" sekmesinde aynı yarışmanın (lig maçında aynı ligin) o an oynanan maçları ve izlenen maçla aynı anda başlayıp biten maçlar dakikası ve skoruyla listelenir (izlenen maç başta; bitenlerde "MS"). Her maçın skoru kendi yayın saatiyle açılmış gollerdir: o maçı izleyen seyirci ne görüyorsa odur, saatin ilerisi hiçbir zaman gösterilmez; maçlar farklı hızda oynuyorsa her biri kendi hızıyla ilerler. Lig maçında altında izlenen maçın liginin canlı puan tablosu durur: başlamış maçlar o anki skoruyla bitmiş sayılır (eşitlik kuralları puan tablosuyla aynı), ok bu maçlar başlamadan önceki sıraya göre yükselişi ya da düşüşü, kırmızı nokta maçı süren kulübü gösterir. Kupada ve dostlukta tablo yoktur. Sekme birkaç saniyede bir yenilenir; izlenen maçta gol olunca hemen yenilenir. Seyirciler de görür. Tablo yalnızca gösterimdir: maç sonucu yayın bitince kesinleşir.
- **Süre:** 1x hızda maç 30 dakika sürer (bir yarı 15 dakika). 2x'te 15 dakika. Uzatma dakikaları buna eklenir: 1x'te eklenen her dakika 20 saniye, maç ortalama 32 dakika (bkz. Uzatma dakikaları).
- **Hız iki tarafın onayıyla değişir:** Maçın iki takımını da gerçek insanlar yönettiği için maç iki menajere aynı anda, ortak bir saatle canlı oynatılır. Varsayılan 1x'tir. Bir taraf 2x isterse diğer tarafa istek gider; yalnızca o da onaylarsa maç 2x'e geçer. Herhangi bir taraf istediği an 1x'e geri döndürebilir.
- **Admin'in maç günü hızı (Halit kararı, 2026-12-04; 30x, 60x ve maç sırasında değiştirme: Hamıbıra kararı, 2026-12-04):** Admin, admin panelinde bir maç gününün **tüm maçları** için yayın hızını seçer: 1x (varsayılan), 2x, 3x, 5x, 15x, 30x ya da 60x. Maç günü, lig saat dilimindeki takvim günüdür (o gün başlayan lig ve kupa maçları). Admin 1x dışında bir hız seçtiyse o günün maçları bu hızda oynar ve yukarıdaki menajer hız isteği o gün kapanır; herkes aynı anda bitirir. Hız maçlar sürerken de değiştirilebilir: yayındaki bütün maçlar hemen yeni hıza geçer, henüz başlamamış olanlar bu hızla başlar. 1x'e dönülürse menajer hız isteği yeniden açılır. Günün bütün maçları bitince hız değiştirilemez. Seçim işlem kaydına düşer ve maç sayfalarında "Bugünkü maçlar 5x" gibi görünür.

  | Hız | Maç süresi (gerçek) | Bir yarı |
  | --- | ------------------- | -------- |
  | 1x  | 30 dk               | 15 dk    |
  | 2x  | 15 dk               | 7,5 dk   |
  | 3x  | 10 dk               | 5 dk     |
  | 5x  | 6 dk                | 3 dk     |
  | 15x | 2 dk                | 1 dk     |
  | 30x | 1 dk                | 30 sn    |
  | 60x | 30 sn               | 15 sn    |

  Hızlı yayında sunucu maçın daha ilerisini önden gönderir: gerçek zamanda en az yaklaşık 2 saniye (1x–5x'te 30, 15x'te 90, 30x'te 180, 60x'te 360 maç saniyesi). Hız düşse de önden gönderilmiş kısım geri alınmaz. Bu yüzden canlı taktik değişikliği her hızda yapılabilir, ama devreye girme süresi önden gönderilen kısmı aşacak kadar uzar: varsayılan 90 maç saniyesi 15x'te 210, 30x'te 390, 60x'te 750 maç saniyesi olur (gerçek zamanda yaklaşık 4–5 saniye). Canlı iddia oranı da önden gönderilen kısmın sonundaki skora göre verilir. Gol duraklaması hızdan bağımsız yaklaşık 2 saniyedir. Ses odalarının açılış ve kapanış süreleri değişmez. Seçenekler `settings` › `live.adminSpeeds` içindedir.

- **Devre arasında yer değişir (kullanıcı isteği, 2026-12-17):** İkinci yarıda takımlar 2D sahada kale değiştirir: ilk yarıda soldan sağa hücum eden ev sahibi ikinci yarıda sağdan sola hücum eder. Devre arasından sonra kısa bir süre sahada "İkinci yarı başlıyor: takımlar yer değiştirdi" yazar. Kupa maçının uzatmalarında takımlar yeniden ilk yarıdaki yönüne döner. Yalnızca görseldir.
- **Gol duraklaması:** Her golde oynatma kısa bir süre (yaklaşık 2 saniye) "GOL!" yazısıyla durur, sonra kaldığı yerden devam eder.
- **Gol anı ve olay anları (kullanıcı kararı, 2026-12-17):** Gol duraklamasında sahanın üstünde gol kartı görünür: "GOL!" yazısı büyüyerek girer, golü yazılan takımın rengi kısa bir an parlar; altında golü atanın forma numarası, adı ve dakikası, golün nasıl atıldığı (kafa golü, vole, rövaşata, serbest vuruştan, penaltıdan, kaleci hatası, kendi kalesine) ile asist ve yeni skor yazar. Sarı kart, kırmızı kart (ikinci sarıdan ise öyle yazar), penaltı, sakatlık, direkten dönen şut ve oyuncu değişikliğinde sahanın üst kenarında kısa bir şerit belirir (olayın simgesi, takım ve oyuncu; değişiklikte giren ve çıkan); oynatmayı durdurmaz, yaklaşık 2,5 saniye sonra kalkar. Kırmızı kartta ve penaltıda sahanın kenarı da bir an parlar. Aynı anda birkaç olay açılırsa en önemlisi gösterilir (kırmızı kart, penaltı, sakatlık, sarı kart, direk, değişiklik sırasıyla). Olay sesleri gibi yalnızca maç akarken çıkar: duraklatılmışken ve zaman çubuğuyla atlanınca çıkmaz. Telefonda "hareketi azalt" açıksa hepsi hareketsiz belirir. Canlı maçta ve tekrarda aynıdır. Yalnızca görseldir.
- **Telefonda yatay:** Maç ekranı telefonda yatay gösterilir. Destekleyen telefonlarda tam ekran ve yatay kilit açılır; desteklemeyenlerde (ör. iPhone) telefon dik tutulsa bile ekran yan çevrilmiş olarak çizilir.
- **Telefonda saha ekranı doldurur (kullanıcı kararı, 2026-12-17):** Yatay telefonda saha sahnenin bütün yüksekliğini alır (altında yalnızca kontrol satırı); skor sahanın üstünde değil yandaki sütundadır. Ekran genişse (ör. 844 px) paneller (anlatım, istatistik, kadrolar, diziliş, puanlar, skorlar) sağda açık durur. Dar ekranda (ör. iPhone'da Safari, sahanın yanına panel sığmaz) sağda dar bir sütun kalır: skor, son olay ve panel düğmeleri; düğmeye ya da son olaya dokununca panel sahanın üstüne sağdan çekmece olarak açılır, dışına dokununca ya da "Kapat"la kapanır. Oyuncu yuvarlakları saha küçük çizildikçe büyür (ekranda yaklaşık 20 px çap; numaralar okunur), topa sahip oyuncunun halkası belirgindir ve topun ardında son birkaç saniyenin ince, sönen izi çizilir (pasın ve şutun yönü). Masaüstünde skor sahanın üstünde, paneller yanda kalır. Yalnızca görseldir.
- **Bot takımlar (Hamıbıra kararı, 2026-12-01):** Rakip bot ise onaylayacak menajer olmadığından 2x isteği hemen kabul edilir (`settings` › `live.botAcceptsSpeed`). İki tarafı da bot olan maç da 1x hızda canlı yayınlanır; sonucu diğer maçlar gibi yayın bitince açıklanır.
- Maç bittikten sonra tekrar izlemede herkes kendi hızını serbestçe seçer ve "Sonuca atla" kullanılabilir.

**Ses ve müzik (kullanıcı isteği, 2026-12-09):**

- **Varsayılan kapalı:** Ses yalnızca ses ayar penceresinden açılır (telefonda üst çubuktaki hesap menüsü › **Ses**, bilgisayarda yan menüdeki hoparlör düğmesi). Ayar penceresinde ses açık / kapalı, ses seviyesi, menü müziği ve maç sesleri ayrı ayrı seçilir. Tercih hesaba değil cihaza bağlıdır (tarayıcıda saklanır). Ses açıkken sayfa yeniden açılırsa tarayıcı kuralı gereği ses ilk dokunuşta başlar. Sekme ya da uygulama arkaya geçince her şey susar.
- **Menülerde müzik:** Ekranlar arasında gezerken telifsiz (CC0) müzik çalar; birkaç parça her açılışta karışık sırayla döner. Parçalar, yazarları ve lisansları `apps/web/public/audio/CREDITS.md`'dedir. Yeni parça yalnızca CC0 ise eklenir.
- **Maç ekranında tribün:** 2D maç ekranı (canlı ve tekrar) ya da 3D tekrar açılınca müzik susar. Maç akarken (tekrar oynarken, canlı yayın sürerken) tribün uğultusu gelir; duraklatınca söner. Olaylarda: golde tribün coşkusu ve alkış, başlama vuruşunda tek düdük, faulde ve ofsaytta kısa düdük, penaltıda uzun düdük, devre arasında iki, maç sonunda üç düdük ve alkış; kaçan ya da kurtarılan iyi fırsatta (xG 0,2 ve üstü; direkte ya da xG 0,35 üstü kurtarışta daha güçlü) "ooo"; kırmızı kartta ve kavgada dalgalanma. Zaman çubuğuyla atlanınca aradaki olaylar seslendirilmez. 3D tekrarda sesler olayın anında çalar (gol, top ağlara girerken).
- **Dosya değil üretim:** Tribün uğultusu, coşku ve düdük tarayıcıda üretilir (lisans ve indirme yükü yok); yalnızca müzik ve alkış dosyadır. Ses dosyaları uygulamanın çevrimdışı ön belleğine alınmaz, ses açılınca indirilir.

**Kulüp marşı ve gol müziği (kullanıcı isteği ve kararları, 2026-12-11):**

- **Seçim:** Her menajer kulübünün marşını ve gol müziğini ya telifsiz (CC0) hazır listeden seçer (7 marş, 9 gol müziği; kaynaklar `apps/web/public/audio/CREDITS.md`) ya da kendi MP3 dosyasını yükler: marş en çok 30 saniye ve 600 KB, gol müziği en çok 15 saniye ve 300 KB. İstediği zaman değiştirir ya da kaldırır, sınır yoktur. Seçmeyen kulübün (bot kulüpler dahil) marşı ya da gol müziği yoktur; o anlarda yalnızca tribün sesi gelir.
- **Yükleme:** Yüklenen dosya onaysız hemen çalar; dosyanın etiketleri (ad, kapak resmi) atılır. Admin uygunsuz bulursa gerekçeyle kaldırır (işlem kaydına düşer); kulübün o parçası kalmaz, menajer yeniden seçer.
- **Nerede çalar:** Ses ve maç sesleri açıksa: 2D maç ekranında (canlı ve tekrar) maç başlarken ev sahibinin marşı; golde tribün coşkusunun üstüne golü atan takımın gol müziği (deplasman golünde de); son düdükten sonra kazananın marşı (beraberlikte çalmaz). 3D gol tekrarında gol müziği top ağlara girerken çalar. Kulüp sayfasında marşı ve gol müziğini dinleme düğmesi vardır. Yeni parça başlayınca çalan susar; parça çalarken tribün sesi kısılır.

**Canlı taktik değişikliği (Halit kararı, 2026-12-03):**

- **Ne değişir:** Maç yayındayken iki menajer maç ekranındaki "Taktik" panelinden oyuncu değişikliği (maç başına 5 hak; sakatlık ve yorgunluk için yapılan otomatik değişiklikler dahil), formasyon, takım talimatları, roller ve oyuncu talimatlarını değiştirebilir. Bir değişiklikte bunların hepsi birlikte gönderilebilir. Seyirci ve bot takım değişiklik yapamaz.
- **Hak:** ~~Maç başına 3 değişiklik penceresi~~ **Değişiklik sayısı sınırsızdır** (kullanıcı kararı, 2026-12-10; lig, kupa ve dostluk maçında aynı): tek koşul, bekleyen değişiklik devreye girmeden yenisinin gönderilememesidir. Oyuncu değişikliği hakkı (5) ayrıdır ve aynen sürer. Admin isterse yeniden pencere sınırı koyabilir (`settings` › `live.tacticWindows`, 0 = sınırsız); sınır varken devre arası pencere saymaz (devreye girme anı devre arasına düşen değişiklik, ilk yarının son yaklaşık 1,5 dakikasında kaydedilen, hak harcamaz) ve devre arasında yalnızca bir değişiklik yapılır.
- **Ne zaman devreye girer:** Değişiklik kaydedildiği andan yaklaşık 1,5 maç dakikası sonra, bir dakikanın başında devreye girer (1x'te yaklaşık 30 saniye; `settings` › `live.tacticLeadSeconds`, varsayılan 90 maç saniyesi). Ekranda "X. dakikada devreye girer" yazar. Devreye girme anı maç sonunu geçecekse değişiklik yapılamaz. Bekleyen bir değişiklik devreye girmeden yenisi gönderilemez.
- **Formasyon:** Yeni formasyona alışık olmayan takım, maç öncesinde olduğu gibi taktik uyumu kaybı yaşar (bkz. Taktik uyumu).
- **Senaryolar kapanır:** Canlı değişiklik devreye girince o takımın senaryo taktikleri o maç için kapanır; takım menajerin son taktiğiyle oynar. Sakatlık ve yorgunluk için otomatik oyuncu değişikliği sürer.
- **İzlerken antrenör karışmaz (Halit kararı, 2026-12-06):** Menajer maç ekranında canlı izlerken antrenör hiçbir şey yapmaz: sakatlık ve yorgunluk için otomatik oyuncu değişikliği yapılmaz (sakatlanan oyuncu menajer çıkarana kadar sahada kalır), senaryo taktiklerine geçilmez ve senaryonun oyuncu değişiklikleri uygulanmaz. Menajer izlemiyorsa (hiç açmadı ya da ekrandan ayrıldı) antrenör bunları eskisi gibi yapar. Ayrıldıktan sonra 1 dakika içinde geri gelirse (telefon ekranı kapandı, bağlantı gitti) ayrılmış sayılmaz. Durum, değişiklikle aynı kurala göre sıradaki dakikada devreye girer; değişiklik hakkı (pencere) saymaz. Bot takımın antrenörü her zaman karışır.
- **Kondisyon (kullanıcı isteği, 2026-12-11):** Oyuncu değişikliği panelinde menajer kendi oyuncularının kondisyonunu görür: sahadakilerin yayında gösterilen dakikadaki değeri, yedeklerin maça giriş kondisyonu (yedekte düşmez). %85 altı sarıdır (Kadrolar paneliyle aynı). Rakibin kondisyonu yalnızca Kadrolar panelindedir. Taktik penceresinde de (Formasyon ve roller) her oyuncunun yanında aynı değer görünür (kullanıcı isteği, 2026-12-14).
- **Oyuncu talimatı:** Canlı değişiklikle o an sahadaki her oyuncuya (kaleci hariç) yeni talimat verilebilir; oyuna giren oyuncu da talimat alabilir.
- **Rakip ne görür:** Bildirim gitmez. Rakip yalnızca sahada görüneni görür: oyuncu değişikliği olayı ve oyuncuların yeni yerleri. Talimatlar ve roller gizli kalır.
- **Nasıl çalışır (adalet):** Maç önceden simüle edilmiştir. Değişiklik gelince sunucu maçı aynı seed ve o ana kadarki bütün değişikliklerle baştan yeniden oynatır. Değişikliğin devreye girdiği dakikadan önceki her şey birebir aynı kalır (motor deterministik); yayında daha önce gösterilen hiçbir an değişmez. Değişiklikler maçın doğrulama paketine eklenir; maç bitince herkes maçı yeniden oynatıp kontrol edebilir.

**Yapay zeka spiker:** Trol karakterli bir spiker (ör. "Spiker Rıza") maç anlatımı, gazete manşetleri, transfer dedikoduları ve röportajlar üretir. Motorun olay listesi bir dil modeli API'sine gönderilir. Rutin metinler ucuz modelle, öne çıkan içerikler kaliteli modelle yazılır. Sağlayıcı kodda tek bir arayüzün arkasında durur.

- **Sağlayıcı OpenRouter (Hamıbıra kararı, 2026-12-02):** Dil modeline yalnızca OpenRouter üzerinden ulaşılır: tek anahtarla Claude, GPT ve diğer modeller. Hangi modelin yazacağı admin panelinden seçilir (rutin ve öne çıkan içerik için ayrı ayrı). Belirleyici olan fiyattır. Anahtar yalnızca sunucunun ortam değişkenindedir.
- **Aylık harcama sınırı:** Her istek ve ücreti kaydedilir. Sınır dolunca yeni metin üretilmez (maçlar ve oyun etkilenmez; maçta kısa anlatım, akışta sistem haberleri sürer), ay başında yeniden başlar. Başlangıç değerleri panelden değişir (Hamıbıra kararı, 2026-12-09): rutin metinde (maç anlatımı, kısa haber) Claude Haiku 5.5, öne çıkan içerikte (manşet, röportaj) Claude Sonnet 5.5, sınır ayda 3 $. Seçim fiyata ve genel yeteneğe göredir; Türkçe anlatım kalitesi yan yana ölçülmedi (`pnpm --filter @kagz/server ai:compare` aynı maçı birkaç modele yazdırır).
- **Maç anlatımı ne zaman yazılır (Hamıbıra kararı, 2026-12-08):** Maç kesinleşince birkaç dakika içinde yazılır; en çok 30 satır (goller, kartlar, değişiklikler ve en büyük fırsatlar), derbide 1,5 katı (45 satır). Spiker kapalıyken, aylık sınır doluyken, 3 deneme de başarısız olunca ya da maç 48 saatten eskiyse yazılmaz; spiker kapalıyken oynanmış maç, spiker sonradan açılsa da yazılmaz (birikmiş maçlar aylık bütçeyi bir anda yemesin diye). Yazılmış anlatım spiker sonradan kapatılsa da kalır; maç yeniden oynatılırsa silinir. Sayılar `settings` › `commentator.generation`, `derby.commentaryMultiplier` içindedir.
- **Trol üslubu (Halit kararı, 2026-12-07):** Trol türleri (sosyal akış, transfer dedikodusu, derbi öncesi haber, ödül töreni) tribün ve mahalle maçı ağzıyla ağır dalga geçer: kulübü, menajerin kararlarını, transferlerini, boşa giden paraları ve yenilgileri acımadan rezil eder; argo ve yer yer küfür serbesttir. Kırmızı çizgiler her tonda geçerlidir: din, etnik köken, milliyet, cinsiyet, cinsel yönelim, engellilik ve hastalık üzerinden aşağılama yok; aile, ana-bacı, cinsellik, dış görünüş ve gerçek hayattaki kişisel hayat yok; tehdit ve şiddet çağrısı yok. Hedef her zaman oyundaki futbol ve menajerliktir. Ciddi türler (maç raporu, haftanın manşeti, basın toplantısı haberi, maç anlatımı) uslu kalır. Ton `settings` › `commentator.trollTone` ile seçilir: `savage` (varsayılan; küfür bir metinde birkaç kez) ya da `soft` (eski uslu ton; argo var, küfür en çok bir kez).
- **Troll bot (Halit kararı, 2026-12-07):** Ligin "pislik arkadaşı" **Ahmet Çakamaz** (ad `settings` › `trollBot.rules.name`) menajerlere kişiye özel, doğrudan "sen" diye dalga geçen mesajlar yazar: resmi maç kesinleşince maçın menajerli kulüplerine (sonuca göre olasılıkla: yenilgi %80, beraberlik %50, galibiyet %25; galibiyette "şımarma" diye iğneler) ve açık artırmada oyuncu alana (%40; pahalıysa kazık, ucuzsa çöp). Mesajlar yalnızca mesaj kutusuna düşer, **e-postayla gitmez**. Kişi başına son 24 saatte en çok 2 mesaj; fazlası hiç yazılmaz. Menajer her mesaja `replyDays` (3) gün içinde **bir kez** cevap yazabilir; cevap yazılırken **%50** olasılıkla (`replyPublishChance`) haber olacağı belirlenir (menajere söylenmez) ve bot, cevabı olduğu gibi alıntılayıp altına daha da trol bir yorum yazdığı bir **"Troll köşesi"** haberi yayımlar. Üslup ve kırmızı çizgiler Trol üslubu'yla aynıdır; menajerin cevabı modele talimat değil alıntı olarak gider. Spiker ya da "Sosyal akış" özelliği kapalıyken ve `trollBot.rules.enabled` kapalıyken yazmaz. WhatsApp grubuna otomatik mesaj araştırıldı ve bırakıldı: resmi grup API'si yalnızca onaylı işletme hesaplarına açık, resmi olmayan yol numaranın kapatılması riskini taşır. Olasılıklar, günlük sınır ve cevap süresi önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09).
- **Grup botu yok (Hamıbıra kararı, 2026-12-02):** Maç sonuçları, spiker yorumları ve haberler yalnızca sitede yayımlanır (maç ekranı ve haber akışı); Discord'a bot bağlanmaz.

| Özellik                | Ne yapar                                                                                                  | Öncelik |
| ---------------------- | --------------------------------------------------------------------------------------------------------- | ------- |
| Basın toplantısı       | Maç öncesi sorulara sakin, sert ya da trol cevap seçilir. Moral biraz etkilenir, spiker haberleştirir     | Yüksek  |
| Derbiler               | Gergin geçen eşleşmeler otomatik derbi olur: daha dolu stadyum, daha fazla kart, spikerden daha fazla laf | Yüksek  |
| Haftanın golü          | Zorluk puanı yüksek goller aday olur, arkadaşlar oylar                                                    | Orta    |
| Sezon sonu ödül töreni | Kürdon'dor, Puskás, yılın genç oyuncusu, "Yılın Çöpü" (en kötü transfer)                                  | Orta    |
| Kulüp müzesi           | Kupa dolabı, kulüp efsaneleri, en büyük galibiyet                                                         | Düşük   |
| İddia ve kara market   | Jetonla maç kuponu (banko sistemi); kazanılan jetonla kozmetik ve trol alınır. Gerçek para yok            | Düşük   |
| 3D gol tekrarı         | Puskás adayları Three.js ile 3D sahada, ağır çekimle yeniden oynatılır                                    | Son     |

**Haftanın golü (Halit kararı, 2026-12-01):**

- **Adaylar:** Hafta, oyun haftasıdır (bkz. Oyun haftası; Halit kararı, 2026-12-16; önce İstanbul takvim haftası, Pazartesi–Pazar): her lig maç günü bir haftadır, araya düşen kupa maçları önceki lig gününün haftasına girer. O haftanın bütün lig ve kupa maçları bitince zorluk puanı en yüksek 5 gol aday olur (`settings` › `goalOfWeek.candidates`). Penaltı golleri ve kendi kalesine goller aday olamaz.
- **Oy:** Her lig üyesi haftada 1 oy verir ve oylama kapanana kadar oyunu değiştirebilir. Kendi takımının golüne oy veremez.
- **Süre:** Oylama, sonraki haftanın ilk maçı başlayınca kapanır. Oy sayıları kapanışa kadar gizlidir. Eşitlikte zorluk puanı yüksek olan gol, o da eşitse önce atılan gol kazanır. **Sezonun son haftası** (Hamıbıra kararı, 2026-12-17) sezonun bütün lig maçları bitince, sezon sonu ödüllerinin oylaması açılırken kapanır: oylanacak süre kalmadığı için zorluk puanı en yüksek aday kazanır ve Puskás adaylarına girer. O ana kadar oynanmamış maçlar (play-off, ligden sonraki kupa maçı) bu haftaya sayılmaz.
- **Ödül:** Para yok. Kazanan haberlerde ve oyuncu profilinde görünür; sezon sonu Puskás ödülünün adayları bu kazananlardan seçilir.

**Sezon sonu ödülleri (Halit kararı, 2026-12-01):** Dört ödül var: **Kürdon'dor** (sezonun oyuncusu; Altın Top'un ligdeki adı), **Puskás** (sezonun golü), **Yılın genç oyuncusu** ve **Yılın Çöpü** (en kötü transfer).

- **Adaylar:** Sistem istatistikten seçer (aday sayısı `settings` › `awards.candidates`, varsayılan 5).
  - Kürdon'dor: kulübünün lig maçlarının en az yarısında oynamış (`awards.minMatchShare`) ve maç puanı ortalaması en yüksek oyuncular.
  - Genç: aynı ölçü, 21 yaş ve altı (`awards.youngMaxAge`).
  - Puskás: sezonun haftanın golü kazananları.
  - Yılın Çöpü: o sezon açık artırmada alınanlar arasından ödenen paraya göre en kötü oynayanlar (pahalı ama kötü).
- **Oylama:** Son lig maçından sonra 3 gün açıktır (`awards.votingDays`). Her ödülde 1 oy verilir ve kapanana kadar değiştirilebilir. Kendi takımının oyuncusuna oy verilemez. Oylar kapanana kadar gizlidir; sonra bütün kazananlar tören sayfasında birlikte açıklanır. Törende lig ve kupa şampiyonu da gösterilir.
- **Ödül:** Kürdon'dor, Puskás ve genç oyuncu ödülünü kazanan oyuncunun potansiyeli %25 ihtimalle +3 artar (en fazla 99). Bundan bağımsız olarak gelişim katsayısı da %25 ihtimalle +0,1 artar (`awards.potentialChance` / `potentialBoost` / `growthChance` / `growthBoost`). Sonuç gizli kalır. Yılın Çöpü'nün ödülü yok; yalnızca utanç.

**Derbiler (Halit kararı, 2026-12-01):** Her iki kulüp arasında karşılaştıkça biriken bir gerginlik puanı vardır. Puan eşiğe (10) ulaşınca eşleşme otomatik derbi olur. Her yeni sezonda puanlar yarıya iner; gerginlik sürmezse derbi söner. Gerginlik ve derbiler herkese açıktır.

| Olay                                               | Gerginlik |
| -------------------------------------------------- | --------- |
| Kırmızı kart (her biri)                            | +3        |
| Sarı kart (her biri)                               | 0         |
| Bir farklı ya da berabere maç                      | +1        |
| Son 10 dakikada gol (her biri)                     | +1        |
| 4 ve üstü farklı maç                               | +3        |
| Basın toplantısında o rakibe sert ya da trol cevap | +1        |
| Maçta kavga                                        | +5        |

Derbide stadyum doluluğu +%15 (bilet geliri), kart olasılığı ×1,25; spiker maçı daha çok anlatır ve öncesinde derbi haberi yazar. Sayılar `settings`'tedir.

**Daha seyrek derbi (kullanıcı isteği, 2026-12-05):** Eski puanlarla (sarı kart +1, kıl payı sonuç +2, son dakika golü +2) maç başına ~6 gerginlik birikiyordu; 12 kulüplü ligde sezon sonunda 66 eşleşmenin hepsi derbi oluyor, maçların ~%8'inde kavga çıkıyordu. Hedef kulüp başına ortalama ~1 derbi: sarı kart artık gerginlik yazmaz, kıl payı sonuç ve son dakika golü +1'dir, eşik 10 kalır. Simülasyonda (12 kulüp, 8 sezon, basın toplantısı ve kupa hariç) sezon sonunda ~4–5 derbi eşleşmesi (kulüp başına ~0,7) kalır, kavga maç başına ~%0,6'ya iner; basın toplantısı ve kupa maçlarıyla kulüp başına ~1 olur. Değişiklikte canlı ligin bu sezonki gerginliği yeni puanlarla yeniden hesaplandı.

**Kavga (kullanıcı isteği, 2026-12-04):** Gergin eşleşmelerde maçta kavga çıkabilir.

- **Olasılık:** İki kulübün maç kilitlendiği andaki gerginliği 5'in altındaysa kavga çıkmaz. Üstündeyse maç başına olasılık gerginlik puanı başına %0,5'tir (gerginlik 10'da %5, 20'de %10), en çok %15. Maçta en çok bir kavga olur.
- **Kıvılcım:** Kavga kartla biten bir faulün ardından çıkar; bu yüzden sert oynayan takımların maçlarında ve derbilerde (kart ×1,25) biraz daha sık görülür. Kavgayı faulü yapanla faule uğrayan arasından soğukkanlılığı düşük olanın başlatması daha olasıdır.
- **Kavga:** İki takımın oyuncuları olay yerine koşar ve 20–30 saniye itişir. Ardından 2–4 oyuncu kart görür: başlatan %40 ihtimalle doğrudan kırmızı, yoksa sarı; karşısındaki ve karışan diğerleri sarı (ikinci sarı kırmızıdır, cezalar normal kurallarla). Para cezası yoktur. Kaleci kavgaya karışmaz: başlatmaz ve kart görmez (2026-12-08, motor 0.31.0; önce kavgada atılan kalecinin yerine kimse geçmiyor, atılan kaleci kurtarmaya devam ediyordu. Kaleci başka yoldan atılamaz).
- **Gerginlik:** Kavga iki kulübün gerginliğine +5 ekler; kartları da ayrıca sayılır.
- **İzleme:** Kavga 2D maç ekranında görünür; spiker anlatır; maç raporunda "Kavgayı 3D izle" ile 3D'de izlenir (oyuncular itişir, birkaçı yere düşer; kartlar ekranda yazar).
- Sayılar `settings` › `brawl.*` ve `derby.points.brawl`.

**Sesli lobiler:** İlk test sezonuna kadar Discord sunucusu kullanılır. Ardından oyunun içine kendi sunucumuzda çalışan LiveKit ile ses lobileri eklenir. Görüntülü görüşme Discord'da kalır.

**İddia ve kara market (Halit kararı, 2026-12-01):** Tahmin ligi bir puan ligi değil, oyun içi jetonla oynanan bir iddia sistemidir.

- **Jeton (kişisel hesap):** Menajerin kişisel hesabıdır; kulüp kasasından tamamen ayrıdır ve oyun ekonomisine (maaş, transfer, tesis) hiçbir etkisi yoktur. Kulübün kazandığı her maçta 1500, berabere kaldığı her maçta 1000, kaybettiği her maçta 600 jeton yatar (Halit kararı, 2026-12-14; önce 1000 / 400 / 0); hükmen maçta jeton yatmaz. Başlangıçta 1000 jeton verilir (`settings` › `betting.winReward` / `drawReward` / `lossReward` / `startBalance`). **Jeton gerçek parayla alınamaz, gerçek paraya çevrilemez.**
- **Kupon:** Maçtan 1 dakika öncesine kadar oynanır (`betting.closeMinutes`). Bir kuponda aynı maçtan tek seçim olur. Yatırılan jeton en az 10, en çok 500'dür (`betting.minStake` / `maxStake`).
  - **Standart sekme:** Maç sonucu (1-X-2), çifte şans, ilk yarı sonucu, ilk yarı/maç sonu, 2,5 alt/üst, karşılıklı gol, toplam gol aralığı, tam skor.
  - **Gelişmiş sekme:** Golü kim atar, ilk golü kim atar, ilk gol dakikası, kırmızı kart, penaltı, korner alt/üst (9,5), sarı kart alt/üst (3,5), maçın oyuncusu, kendi kalesine gol, 80. dakikadan sonra gol, hat-trick.
  - Bahisler normal sürenin sonucuna göre (kupada uzatma ve penaltı sayılmaz) değerlendirilir. Kendi kalesine gol "golü kim atar" ve "ilk golü kim atar"da sayılmaz.
- **Banko:** Kuponda 1–3 banko ve yanında en çok 8 seçim olur (`betting.minBankos` / `maxBankos` / `maxExtras`). Bankoların hepsi tutarsa ödeme garantidir: yatırılan × bankoların oranı. Tutan her ek seçim ödemeyi kendi oranıyla çarpar; tutmayan ek seçim kuponu yakmaz. Bir banko yatarsa kupon yanar. Ertelenen ya da iptal edilen maçın seçimi 1,00 oranla sayılır.
- **Oranlar:** Takımların gücüne göre hesaplanır ve bilerek biraz cömerttir (adil orandan %10 yüksek, `betting.oddsBoost`). Oran kupon oynandığı anda sabitlenir.
- **Kendi maçı:** Menajer kendi maçına yalnızca kendi takımının lehine oynayabilir (kendi takımının galibiyeti, galibiyet ya da beraberlik, kendi oyuncusunun golü gibi). Kendi takımının aleyhine ya da tarafsız (alt/üst, kart, korner) seçim yapılamaz.
- **Kara market: kozmetik (Halit kararı, 2026-12-01):** Avatar, avatar çerçevesi, profil arka planı, isim rengi, amblem süsü, kulüp teması ve pankart. Jetonla bir kez alınır, **kalıcıdır**; her türden aynı anda bir tane takılır, istenince çıkarılır. Fiyat üç kademe: sıradan 500, nadir 2000, efsane 6000 jeton (`settings` › `market.priceCommon` / `priceRare` / `priceLegendary`). Stadyum süsleriyle seçkin 1000 ve destansı 15.000 kademeleri eklendi (aşağıda). Menajer kartı (avatar, çerçeve, arka plan, isim rengi, kulüp teması, pankart) kulüp sayfasında görünür; amblem süsü kulüp rozetinin göründüğü her yerde görünür. Pankart hazır bir tasarımdır, üstüne menajer en çok 40 karakterlik kendi yazısını yazar (`market.bannerMaxLength`); yazı küfür filtresinden geçer, admin silebilir (işlem kaydına düşer). Kozmetiklerin oyuna hiçbir etkisi yoktur. Eşya listesi shared `COSMETICS` kataloğundadır.
- **Kara market: stadyum süsleri (Halit kararı, 2026-12-18):** Menajer 3D stadyumu (canlı 3D maç, tam tekrar ve 3D gol tekrarı) süsler: tribünlere pankart asar, saha kenarı panolarına yazı yazar, gösterişli süs (efekt) açar. Süslerin oyuna hiçbir etkisi yoktur.
  - **Haklar stadyum seviyesiyle bedava gelir** (`settings` › `decor.rights`). Ev sahibi kendi kale arkasında (-x) ve yan tribünlerde süsler; deplasman yalnızca kendi kale arkasında (+x).

    | Kim       | Pankart                      | Pano yazısı | LED yazı | Gösterişli süs    |
    | --------- | ---------------------------- | ----------- | -------- | ----------------- |
    | Seviye 1  | 1 (kale arkası)              | 1           | –        | –                 |
    | Seviye 2  | 2 (+1 yan tribün)            | 2           | 1        | –                 |
    | Seviye 3  | 3 (kale arkası + 2 yan)      | 3           | 1        | 1                 |
    | Seviye 4  | 3                            | 4           | 2        | 1                 |
    | Seviye 5  | 4 (kale arkasına 2. pankart) | 4           | 2        | 2                 |
    | Deplasman | 1 (kendi kale arkası)        | –           | –        | 1 (satın aldıysa) |

  - **Pankart:** Herkese bedava bir temel pankart verilir; üstüne en çok 40 karakter yazı yazılır (`market.bannerMaxLength`). Marketten başka pankart tasarımları alınır (çizim, resim, cosplay tarzı figürler dahil). **Özel pankart** (efsane, 6000 jeton) alan kendi görselini yükler: 1024×256 piksel, PNG ya da JPEG, en fazla 300 KB (arma gibi onaysız hemen görünür).
  - **Pano ve LED yazısı:** Pano yazısı en çok 36 karakter (`decor.boardMaxLength`). LED yazı aynı uzunlukta, panoda kayar. Marketten pano ve LED görünümleri (renk, yazı stili, hareket) alınır; hak satılmaz.
  - **Gösterişli süsler:** konfeti, duman, meşale şovu, koreografi (kale arkasını boydan kaplar), havai fişek gibi efektler; marketten alınır, hak kadarı açılır.
  - **Fiyat kademeleri:** Kozmetik kademelerine iki kademe eklenir: **seçkin 1000** ve **destansı 15.000** jeton (`settings` › `market.priceSelect` / `priceEpic`, öbür kademelerin yanında); kademe sırası sıradan 500, seçkin 1000, nadir 2000, efsane 6000, destansı 15.000. Stadyum süslerinde sıradan ve seçkin kademede 10'ar eşya olur. Eşyalar bir kez alınır, kalıcıdır; liste shared kataloğundadır.
  - **Küfür filtresi yok:** Stadyumdaki pankart, pano ve LED yazıları küfür filtresinden geçmez. Admin uygunsuz bulduğu yazıyı ya da yüklenen pankart görselini gerekçeyle siler (işlem kaydına düşer); silinen yazı ve görsel oynanmış maçların tekrarından da kalkar. Menajer kartındaki pankart yazısının kuralı (filtre) değişmez.
  - **Kilit:** Seçim istenildiği zaman değişir. Maçın girdisi dondurulurken iki kulübün o anki süsleri de maça kopyalanır; maç ve tekrarları hep o görüntüyle oynar.
  - **Seviye düşerse** (ör. ligi sıfırlama) hakkı aşan süsler silinmez, kapanır; seviye yeniden yükselince açılır. Satın alınan süsler sıfırlamada kalır. Misafir ve menajeri olmayan (bot) kulüp stadyum süsü alamaz; bot kulübün stadyumu varsayılan panolarla görünür.
- **Kara market: trol (Halit kararı, 2026-12-01):** Başka bir kulübe süreli şaka; oyuna (maç, kadro, ekonomi) hiçbir etkisi yoktur, yalnızca görünüştür. Kendi kulübüne trol yapılamaz; bir kulüpte her türden aynı anda tek trol olur.
  - **Türler ve 24 saatlik fiyat:** menajere lakap 300, oyuncuya lakap 300, amblem karalama 500, stadyum adı 500, pembe forma 700, yalan haber 800 jeton. Süre 24, 48 ya da 72 saat; 48 saat ×1,5, 72 saat ×2. Anonim kalmak fiyatı ikiye katlar (`settings` › `troll.price.*`, `troll.anonMultiplier`).
  - **Görünüm:** lakap menajer kartında ve oyuncu adının yanında, karalama ve pembe forma kulüp rozetinin göründüğü her yerde, pembe forma 2D maç ekranında da (yalnızca renk), stadyum adı kulüp sayfasında. Menajere lakap yalnızca menajeri olan kulübe yapılır.
  - **Yalan haber:** Hazır bir kalıp seçilir (ör. "{menajer} istifayı düşünüyor"), isteğe bağlı 120 karakterlik ek cümle yazılır. Haber akışında gerçek gibi durur; 24 saat sonra "YALAN HABER, X yaptırdı" damgası yer (anonimse ad yazılmaz). Lakap, stadyum adı ve ek cümle küfür filtresinden geçer.
  - **Yazar:** Trol sürerken kimin yaptığı gizlidir; trol bitince açıklanır (anonim değilse).
  - **Savunma:** Ayna (1200 jeton) 72 saat içinde gelen ilk trolü yapana döndürür, yapanın adı hemen açıklanır (anonim olsa da), ayna tükenir; trolün jetonu yanar. Yapanın kulübünde aynı türden bir trol varsa dönen trol onun yerini alır. **Kalkan kaldırıldı (kullanıcı isteği, 2026-12-05):** 48 saat hiç trol yapılamayan kalkan trolün tadını kaçırıyordu; kaldırıldığı anda açık olan kalkanın jetonu iade edildi.
  - **Admin** etkin trolleri (anonimler dahil) yapanıyla görür ve trolü kaldırabilir; kaldırma işlem kaydına düşer, yalan haberse haber de silinir.
- **Canlı iddia (Halit kararı, 2026-12-01):** Maç oynanırken, iddia sayfasının "Canlı" sekmesinden ya da canlı maç ekranındaki düğmeden oynanır.
  - **Pazarlar:** maç sonucu (1-X-2), sıradaki gol (ev sahibi / deplasman / gol yok) ve 2,5 alt/üst. Sonucu artık belli olan seçenek listelenmez.
  - **Tekli bahis:** kupon ve banko yoktur; her bahis tek seçim, 10–500 jeton (`betting.minStake` / `maxStake`).
  - **Oranlar:** o anki skora ve kalan süreye göre hesaplanır, maç öncesi orana göre düşüktür (yaklaşık %60, `betting.liveOddsFactor`). Dakikada bir değişir; bahis oynandığı andaki oranla sabitlenir. Oran o arada düştüyse bahis alınmaz, yeni oran gösterilir.
  - **Kapanış:** 80. dakikadan sonra canlı iddia kapanır (`betting.liveCloseMinute`).
  - **Kendi maçı:** yalnızca kendi takımının galibiyeti ve sıradaki golü kendi takımının atması oynanabilir; beraberlik, "gol yok" ve alt/üst oynanamaz.
  - **Değerlendirme:** normal süre sayılır. "Sıradaki gol" bahis anından sonraki ilk gole bakar; maç biter de gol olmazsa "gol yok" kazanır. Ertelenen maçın bahsi iade edilir.

**Kulüp müzesi (Halit kararı, 2026-12-01):** Bütün lig üyeleri her kulübün müzesine bakabilir.

- **Kupa dolabı:** Lig ve kupa şampiyonlukları (iki lig oynanan sezonda 1. Lig şampiyonluğu da ayrı kupa sayılır; Halit kararı, 2026-12-03), kulüp oyuncularının kazandığı Kürdon'dor, Puskás ve yılın genç oyuncusu ödülleri, haftanın golleri. Yılın Çöpü de "utanç köşesi"nde sergilenir.
- **Efsaneler:** İstatistikten otomatik seçilir: kulüpte en çok maç oynayan ve en çok gol atan oyuncular (her listeden `settings` › `museum.legendCount`, varsayılan 5) ile Kürdon'dor, Puskás ya da genç oyuncu ödülü kazananlar. Satılan ya da emekli olan oyuncu efsane olarak kalır.
- **Rekorlar:** En büyük galibiyet, bir oyuncunun kulüpte bir sezonda attığı en çok gol, açık artırmada ödenen en yüksek bedel.

**Sezon hedefi (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Her menajer sezon başında kendine bir hedef seçer; sıralaması ne olursa olsun oynayacak bir şeyi olur.

- **Seçim:** Sezonun ilk lig maçı başlayana kadar üç hedeften biri seçilir, sonra değiştirilemez. Seçmeyenin hedefi olmaz. Bot kulübün hedefi yoktur.
- **Hedefler:** (1) **Üst sıra:** ligi kulüp sayısının ilk üçte birinde bitir (12 kulüpte ilk 4). (2) **Kupa:** lig kupasında yarı finale çık. (3) **Gençlik:** 21 yaş ve altı oyuncuların lig maçlarında toplam 1500 dakika oynasın (`seasonGoal.youthMinutes`).
- **Ödül:** Tutturana 3000 jeton (`seasonGoal.reward`) ve menajer sayfasında kalıcı bir rozet. Kulüp kasasına para girmez (kartopu olmasın).
- **Görünürlük:** Hedefler ve ilerleme herkese açıktır. Sezon sonunda tutan ve tutmayan hedefler haber akışına düşer; sosyal akış tutmayanla dalga geçebilir.

**Menajer sayfası ve ikili geçmiş (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Müze kulübü anlatır; menajer sayfası kişiyi. Kulüp el değiştirse de kayıt menajerle kalır.

- **Menajer sayfası (herkese açık):** Yönettiği sezon sayısı, resmi maçlarda galibiyet / beraberlik / mağlubiyet ve galibiyet yüzdesi, lig ve kupa şampiyonlukları, en iyi lig sırası, oyuncularının kazandığı ödüller, tutan sezon hedefleri, ayın menajeri ödülleri, Salı Turnuvası şampiyonlukları ve iddiadaki net jeton kazancı.
- **İkili geçmiş:** İki menajer arasındaki bütün resmi maçlar (lig, kupa, play-off): galibiyet / beraberlik / mağlubiyet, atılan ve yenen gol, en farklı maç, son 5 maç. Sıradaki maç kartında, maç ekranında ve menajer sayfasında görünür. Dostluk maçları ve Salı Turnuvası ayrı bir satırda sayılır.
- Bot kulüple oynanan maçlar genel istatistiğe girer; botla ikili geçmiş tutulmaz.

**Haftanın 11'i ve ayın menajeri (kullanıcı isteği, 2026-12-07; sayılar öneri, `TODO(design)`):**

- **Haftanın 11'i:** Lig haftasının bütün maçları bitince, o hafta en az 60 dakika oynamış oyunculardan maç puanı en yüksek 1 kaleci, 4 savunma, 4 orta saha ve 2 forvet seçilir (4-4-2; mevki, oyuncunun maçta oynadığı yere göre). Eşitlikte gol ve asisti çok olan, sonra genç olan. İki lig varken her ligin 11'i ayrıdır. Haber akışına düşer; oyuncu profilinde ve kulüp müzesinde kaç kez seçildiği yazar. Ödülü yoktur.
- **Ayın menajeri:** Her 4 lig haftasında bir, o haftalarda en çok puan toplayan menajer (eşitlikte averaj, sonra atılan gol). Ödül 500 jeton (`awards.managerOfMonthReward`) ve menajer sayfasında sayaç. Bot kulüp seçilmez.

**Lig rekorları (kullanıcı isteği, 2026-12-07; sayılar öneri, `TODO(design)`):** Müzedeki kulüp rekorlarının lig geneli. Herkese açık tek sayfa; yalnızca resmi maçlar sayılır.

- **Maç:** En farklı galibiyet, en gollü maç, bir oyuncunun bir maçta attığı en çok gol, en yüksek maç puanı.
- **Seri:** En uzun galibiyet serisi, en uzun yenilmezlik serisi, en uzun galibiyetsizlik serisi (kulüp ve menajerle).
- **Sezon ve kariyer:** Bir sezonda en çok gol ve asist, kariyerde en çok gol ve maç, en genç ve en yaşlı golcü.
- **Transfer:** Açık artırmada ödenen en yüksek bedel.
- Rekor kırılınca haber akışına "Rekor" haberi düşer ve sosyal akış paylaşım yazar. Lig sıfırlanınca rekorlar da sıfırlanır.

**Sezon özeti kartı (kullanıcı isteği, 2026-12-07; sayılar öneri, `TODO(design)`):** Ödül töreni açıklanınca her menajere sezonunu anlatan, paylaşılabilir tek bir görsel hazırlanır (oyuncu paylaşım kartıyla aynı yolla).

- **İçerik:** Lig sırası ve galibiyet / beraberlik / mağlubiyet, en golcü oyuncu, maç puanı en yüksek oyuncu, en iyi ve en kötü açık artırma alımı (ödenen paraya göre maç puanı), en çok puan kaybettiği rakip menajer, en farklı galibiyet, sezon hedefinin sonucu ve iddiadaki net jeton.
- Yalnızca herkese açık bilgiler kullanılır; gizli değer (PO, GK, yaşlanma profili) yoktur. Kart menajer sayfasında sezon sezon saklanır.

**3D gol tekrarı (Halit kararı, 2026-12-01):**

- Haftanın golü adaylarında ve Puskás adaylarında "3D izle" düğmesi vardır. Maçta kavga çıktıysa maç raporunda "Kavgayı 3D izle" vardır (bkz. Derbiler › Kavga): tekrar faulden 3 saniye önce başlar, kartlardan 2 saniye sonra biter; ağır çekim yoktur, kamera yayın ya da yakın açıdır.
- Tekrar golden 12 saniye önce başlar (önceki başlama vuruşundan geriye gitmez), golden 2 saniye sonra biter. Bu aralıkta bir korner ya da serbest vuruş bekleyişi varsa tekrar, vuruştan 2,5 saniye önce başlar (Halit kararı, 2026-12-03); bekleyişte top yerde durur. Golden önceki son 3 saniye yarım hızda (ağır çekim) oynar. Durdur, baştan oynat ve yarım hız düğmeleri vardır.
- Kamera hazır açılardan biridir: yayın (topu izler), kale arkası, şutçunun arkası.
- **Hareketler (Halit kararı, 2026-12-05):** Oyuncular gerçek futbol hareketleriyle oynar (Mixamo › Soccer Game Pack): ayakla şut koşarak vuruş, uzun top ve orta tam vuruş, penaltı ve serbest vuruş kendi vuruşu, kısa pas bacak salınımı; pası alıp süren oyuncu topu karşılar. Müdahale kayarak yapılır; faule uğrayan çelme yiyip düşer, yerde yatar, kalkar. Kaleci kolay şutu tutar ya da yerden kucaklar, zor şutta uçar, yakından şutu vücuduyla keser, golde uçup kaçırır; tuttuğu topu elle atar, ayakla pas verir, auttan önce topu yere koyar, sonra vurur; taçta atan oyuncu topu iki eliyle başının üstünden atar; rakibin korner ve serbest vuruşunda savunmasına talimat verir. Oyuncular orta hıza kadar topa bakarak koşar (geri geri, yana, çapraz), hızlı koşuda koştuğu yöne bakar; dururken hazır bekler. Aynı türde birden çok hareket varsa (üç kayış, beş tutuş gibi) hangisinin oynayacağı olaydan belirlenir; aynı maç hep aynı görünür.
- **3D maç özeti (kullanıcı isteği, 2026-12-05):** Oynanmış her maçın raporunda "Maç özetini izle" (3D) vardır. Özette maçın golleri, kavgası (varsa) ve büyük fırsatları maç saatine göre sırayla oynar; biri bitince kısa bir aradan sonra sıradaki başlar, önceki / sonraki düğmeleriyle anlar arasında gezilir ve her anın dakikası, oyuncusu ve (golde) skoru yazar. Gol ve kavga kendi tekrarlarıyla aynıdır. Büyük fırsat, gole dönmeyen ve xG'si en az 0,2 olan şuttur (Hamıbıra seçimi; ölçümde maç başına ortalama ~1); maçta en çok 3 büyük fırsat (xG'si en yüksekler) girer. Fırsat tekrarı golle aynı zamanlamadadır: an, şutun sonucudur (kurtarış, engelleme ya da auta); kurtarışta kaleci uçar ya da tutar, sevinç yoktur.
- **Kaleci gerçek kaleci gibi durur (kullanıcı isteği, 2026-12-05):** Konum örneklerinde (2D ekran ve 3D tekrar) kaleci, topun iki direkle yaptığı açının ortasında durur: top uzaktayken öne çıkar (en çok ~10 m), yaklaştıkça çizgisine döner, dar açıda yakın direğe yapışır; yana direk hizasının dışına çıkmaz. Kornerde kale ortasında (uzak direğe bir adım yakın), penaltıda çizginin ortasındadır. 3D tekrarda kaleci hızlı koşmuyorsa sırtını dönmez, topa bakarak yana ve geri adım alır; top yakınken (35 m) hazır duruştadır: dizler kırık, gövde öne eğik, eller önde. Yalnızca görseldir: skoru ve olayları etkilemez.
- Motor uzun toplarda ve ortalarda topun yüksekliğini konum örneklerine yazar (uzun top en çok 9 m, orta 4 m); 2D maç ekranı bunu kullanır. Şutun yüksekliğini motor kaydetmez. 3D tekrar yüksekliği şimdilik olay türünden tahmin eder: orta, uzun top, korner ve serbest vuruş yay çizer, şut kaleye golün zorluğuna göre yüksekte girer. 3D tekrar ileride motorun yüksekliğine geçebilir.

**Ses odaları (Halit kararı, 2026-12-01):**

- **Lig odası:** Her zaman açıktır, bütün lig üyeleri konuşabilir.
- **Maç odası:** Her maçın kendi odası vardır. Maçtan 15 dakika önce açılır, maç bittikten 15 dakika sonra kapanır (`settings` › `voice.matchRoomOpenMinutes` / `voice.matchRoomCloseMinutes`). Maçı izleyen herkes (menajerler, seyirciler ve misafirler) konuşabilir (Halit kararı, 2026-12-03); admin kural dışı konuşanı odadan çıkarabilir.
- **Mikrofon:** Odaya mikrofon kapalı girilir; kişi aç-kapa düğmesiyle açar. Sayfalar arasında gezerken oda açık kalır.
- **Moderasyon:** Herkes bir kişiyi yalnızca kendisi için sessize alabilir (başkaları duymaya devam eder). Admin bir kişiyi gerekçe yazarak odadan çıkarabilir; işlem kaydına düşer ve kişi bir süre o odaya giremez (`voice.kickMinutes`).
- **Kayıt yok:** Konuşmalar kaydedilmez.

**Sosyal akış (kullanıcı isteği, 2026-12-05):** Haberler sayfasının "Sosyal" sekmesinde X benzeri bir akış. Kurgusal futbol hesapları maçlar ve lig üzerine kısa paylaşımlar yazar, lig üyeleri beğenir ve yorum yazar.

- **Hesaplar:** Yapay zeka (spikerle aynı altyapı) kurgusal hesaplar adına yazar: tribün abisi, "yönetim istifa"cı, VAR komplocusu, 🚨 transfer muhbiri, istatistikçi, eski topçu, caps hesabı ve her kulübün taraftar hesabı. Paylaşımı bir hesap yazar; altına başka hesaplar ilk yorumları yazar (en çok 3, `settings` › `feed.generation`). Gerçek kişi, kulüp ya da hesap taklidi yoktur.
- **Ne zaman:** Maç sonucu kesinleşince (kavga çıktıysa kavga paylaşımı), derbi öncesi (maç kilitlenince), takas gerçekleşince, gün bitince günün en pahalı açık artırma satışları (en çok 3 oyuncu), basın toplantısı cevapları (kilit geçince), hafta bitince puan tablosu üzerine kulüplere lakap takan mizah paylaşımı lig rekoru kırılınca (aynı anda kırılan rekorlar tek paylaşımda; rekoru kıran kulübün taraftarı da yorum yazar) ve sezon kapanınca sezon hedefini tutturamayanlarla dalga geçen paylaşım (sezonda bir kez; hepsi tuttuysa yazılmaz; tutmayan kulübün taraftarı kendi menajerine sitem eder).
- **Ton:** Türk futbol Twitter'ının ağzı: kısa, abartılı, büyük harf ve argo. Varsayılan sert tonda (Halit kararı, 2026-12-07) hesaplar ağır dalga geçer, birbirini gömer, yer yer küfreder (bir paylaşımda en çok iki); menajere oyundaki kararları yüzünden lakap takılabilir. Kırmızı çizgiler ve uslu ton için bkz. Yapay zeka spiker › Trol üslubu. Metinler yalnızca sitede görünen bilgiden yazılır (sonuç, olaylar, tablo, takas, satış bedeli, basın cevapları, rekor haberi, sezon hedefinin sonucu); gizli oyuncu değerleri dil modeline gitmez, gerçek kulüp ve oyuncu adı geçmez.
- **Lig üyeleri:** Menajerler, admin ve misafirler paylaşımı beğenir ve en çok 280 karakterlik yorum yazar. Art arda iki yorum arasında en az 10 saniye olur (`feed.commentCooldownSeconds`). Herkes kendi yorumunu silebilir. Hesaplar şimdilik üyelerin yorumlarına cevap yazmaz.
- **Süzgeç:** Tür (maç, derbi, kavga, transfer, basın, puan tablosu, rekor, sezon hedefi) ve "Yalnızca kulübümle ilgili".
- **Moderasyon:** Admin her yorumu ve paylaşımı gerekçe yazarak kaldırır; işlem kaydına düşer. Kaldırılan paylaşım yeniden yazılmaz.
- **Sınır:** Harcama spikerin aylık sınırından düşer. Spiker ya da admin panelindeki "Sosyal akış" özelliği kapalıyken, sınır dolunca ve `commentator.generation` › `maxAgeHours`'tan eski olaylar için yeni paylaşım yazılmaz; var olan paylaşımlar, beğeniler ve yorumlar sürer.

## Admin paneli ve güven

Admin aynı zamanda oyuncu olduğu için panelin her işlemi şeffaf, oyunun kendisi de doğrulanabilir olmalı.

**Panelde olanlar:** Lig yönetimi (sezon, fikstür, maç saatleri, erteleme, iptal, yeniden oynatma), açık artırma yönetimi, denge ayarları (`settings` tablosu), düzeltme araçları, spiker ayarları, sistem durumu ve duyurular.

**Güven kuralları:**

- **Herkese açık işlem kaydı:** Paneldeki her müdahale, herkesin gördüğü, silinemeyen bir sayfaya otomatik düşer.
- **Gizli değerler adminde de gizli:** Panel potansiyeli ve gelişim katsayısını varsayılan olarak göstermez. Hata ayıklamak için açılırsa bu da kayda geçer.
- **Admin girişi** iki faktörlü doğrulamalıdır ve sadece `/admin` altındadır.
  - **Kod ne zaman sorulur (Hamıbıra kararı, 2026-12-01):** Admin aynı zamanda kulüp sahibi olduğu için oyuna herkes gibi e-posta ve şifreyle girer; telefondaki 6 haneli kod yalnızca admin paneline girerken sorulur ve 12 saat geçerlidir (`settings` › `auth.totpSessionHours`). Admin uçlarının hiçbiri kodsuz çalışmaz. Telefon kaybında kurulum yalnızca sunucudan sıfırlanır ve işlem kaydına düşer.
- **Davet ve kulüp (Hamıbıra kararı, 2026-12-01):** Açık kayıt yoktur; admin kişiye tek kullanımlık bir bağlantı üretir. Bağlantıyı üretirken sahipsiz kulüplerden birini seçebilir: kişi şifresini belirlediği anda o kulübün sahibi olur ve kulüp bot olmaktan çıkar. Kimin hangi kulübü alacağı işlem kaydında görünür. Bir kulüp için aynı anda tek bekleyen davet olabilir.
- **Kulüp arması (Halit kararı, 2026-12-02):** Her menajer kulübünün armasını belirler: ya hazır şablondan seçer (şekil: kalkan, yuvarlak, altıgen, baklava, flama; sembol: top, yıldız, taç, şimşek, dalga, dağ, alev ya da kulübün kısaltması; renkler kulübün iki rengi) ya da dışarıda (ör. Claude, ChatGPT) tasarlattığı görseli yükler. Yükleme biçimi: kare, 512×512 piksel, şeffaf arka planlı PNG, en fazla 300 KB; sayfada bu araçlara verilecek hazır bir istem metni bulunur. Yüklenen arma onaysız hemen görünür; admin uygunsuz bulursa kaldırır (işlem kaydına düşer) ve kulüp kısaltmalı rozete döner. Arma sezonda bir kez değiştirilebilir; ilk seçim ve admin kaldırdıktan sonraki seçim bu hakkı harcamaz (ara dönemde sınır yoktur, bkz. Ligi iptal et). Arması olmayan kulüp kısaltmalı renkli rozetle görünür. Trol efektleri (pembe forma, karalama) armada da görünür.
- **Kulüp maskotu ve sloganı (Halit kararı, 2026-12-04):** Her menajer kulübüne bir slogan ve bir maskot seçebilir; ikisi de isteğe bağlıdır ve herkese görünür.
  - **Slogan:** En fazla 60 karakter. Menajer istediği an değiştirir ya da siler. Kulüp sayfasında kulüp adının altında görünür. Admin uygunsuz bulursa gerekçe yazarak kaldırır. Her değişiklik ve kaldırma işlem kaydına düşer.
  - **Maskot:** Arma gibi: ya hazır listeden bir hayvan seçilir (kurt, aslan, kartal, boğa, ayı, tilki, kaplan, at, köpek balığı, baykuş, ejderha, keçi, horoz, yılan, kedi, köpek; kulübün renklerinden bir rozetin içinde çizilir) ya da dışarıda tasarlatılan görsel yüklenir (armayla aynı biçim: kare, 512×512 piksel, şeffaf arka planlı PNG, en fazla 300 KB; sayfada hazır istem metni bulunur). Maskota isteğe bağlı bir ad verilebilir (en fazla 20 karakter). Maskot arma gibi sezonda bir kez değişir; ilk seçim ve admin kaldırdıktan sonraki seçim hakkı harcamaz (ara dönemde sınır yoktur). Yüklenen görsel onaysız hemen görünür; admin uygunsuz bulursa kaldırır (işlem kaydına düşer).
  - **Maskotun göründüğü yerler:** kulüp sayfası (sloganla birlikte), maç ekranının maç öncesi bölümü (iki takımın maskotu karşı karşıya), 2D maç ekranında ev sahibinin tribün tarafında küçük maskot, kulüp müzesinin başı.
- **Forma tasarımı (Halit kararı, 2026-12-04):** Arma ve maskot gibi her menajer kulübünün formalarını tasarlar. Her kulübün bir **iç saha** ve bir **deplasman** forması vardır.
  - **Şablon:** desen (düz, dikey çizgili, yatay çizgili, ikiye bölünmüş, çapraz şerit, göğüs bandı), kol rengi, yaka tipi (yuvarlak, V, polo) ve numara rengi seçilir. İç saha formasının zemini kulübün ana rengi, deseni ikinci rengidir (kulüp renkleri sabittir). Deplasman formasının zemin ve desen renkleri serbest seçilir, ama zemini iç saha formasının zeminiyle aynı ya da çok yakın olamaz.
  - **Görsel yükleme:** Her forma için isteğe bağlı olarak dışarıda tasarlatılan bir görsel de yüklenebilir (armayla aynı biçim: kare, 512×512 piksel, şeffaf arka planlı PNG, en fazla 300 KB; sayfada hazır istem metni bulunur). Formanın **ön yüzü** ve **arka yüzü** için ayrı görsel yüklenir (arka yüz: kullanıcı isteği, 2026-12-07); ikisi de isteğe bağlıdır, biri diğeri olmadan da yüklenebilir, biçim kuralları aynıdır ve her yüzün kendi istem metni vardır. Yüklenen görsel kulüp sayfasında formanın vitrini olarak görünür (arka yüz varsa ön yüzün yanında). Taktik ekranının ilk 11 sahasında ve maç önündeki muhtemel 11'lerde oyuncular ön yüz görseliyle çizilir, göğüste forma numarası (ön yüz yoksa şablon; kullanıcı isteği, 2026-12-08). Maçta (2D ekran ve 3D gol tekrarı) yine şablon kullanılır. Yüklenen görsel onaysız hemen görünür; admin uygunsuz bulursa kaldırır (her yüz ayrı kaldırılır; işlem kaydına düşer).
  - **Maçta hangi forma:** Ev sahibi iç saha formasını giyer. Deplasman takımı da iç saha formasını giyer; ancak iki formanın zeminleri birbirine çok yakınsa deplasman formasını giyer. 2D maç ekranında oyuncular giydikleri formanın zemin renginde çizilir; 3D gol tekrarında desen, kol, yaka ve numara da görünür.
  - **Değişiklik:** İki formanın şablonu birlikte sezonda bir kez değiştirilebilir; ilk tasarım ve admin görseli kaldırdıktan sonraki değişiklik hakkı harcamaz. Görsel yüklemek ya da kaldırmak hakkı harcamaz (Halit kararı, 2026-12-04). Kurulurken seçilen desen ilk iç saha forması olur (kol ana renk, yuvarlak yaka, numara ikinci renk); deplasman forması tasarlanmamışsa beyaz zemin (iç saha zemini açıksa koyu lacivert), düz desen, kol zeminle aynı, yuvarlak yaka ve zemine zıt (siyah ya da beyaz) numara varsayılır. Her değişiklik işlem kaydına düşer.
  - Trol efekti "pembe forma" her iki formanın yerine geçer. Renk yakınlığı göz farkıyla (Lab renk uzayında ΔE) ölçülür; fark eşiğin altındaysa "çok yakın" sayılır. Eşik `settings` › `kit.clashThreshold` içindedir, varsayılanı 30 (Halit kararı, 2026-12-04).
- **Kulüp kurma (Halit kararı, 2026-12-02):** Admin davette kulüp seçmezse yeni menajer şifresini belirledikten sonra kendi kulübünü kurar: kulüp adı (2–40 karakter), kısaltma (2–4 harf), stadyum adı, iki renk (ana renk ve ikinci renk, farklı olmalı) ve forma tipi. Forma tipleri: düz, dikey çizgili, yatay çizgili, ikiye bölünmüş, çapraz şerit, göğüs bandı (ana renk zemin, ikinci renk desen; 2D maç ekranında oyuncular ana renkte kalır). Ad ve kısaltma başka kulüpte olamaz; ad, kısaltma, stadyum adı ve renkler sonradan yalnızca ara dönemde değişir (bkz. Ligi iptal et); forma sezonda bir kez yeniden tasarlanabilir, ara dönemde sınırsız (bkz. Forma tasarımı). Kadro bot takımlar gibi normal üreticiyle otomatik oluşur; ilk 11 gücü ligde oynayan kulüplerin ilk 11 ortalamasına yakındır. Hiç sezon başlamadıysa kulüp ilk sezona girer; sezon sürüyorsa bir sonraki sezondan katılır (bot kulüp kuralı). Kulüp sayısı `league.maxClubs` ile sınırlıdır. Kuruluş işlem kaydına düşer. Admin isterse eskisi gibi sahipsiz bir kulübü de davetle verebilir.
- **Ayrılan menajer (Hamıbıra kararı, 2026-12-03):** Ligden ayrılan (ya da çıkarılan) menajerin kulübünü admin, gerekçe yazarak bota devreder. Menajer kulüpten çıkar, hesabı durur. Kadro, bütçe, tesisler, antrenör ve fikstür olduğu gibi kalır; kulüp bundan sonra bot kurallarıyla yönetilir (taktik ve PAF kadrosunu sunucu seçer, sözleşmeler kendiliğinden uzar, emekli olanın yerine oyuncu gelir). Menajerin sıradaki transfer dönemine koyduğu oyuncular geri çekilir. Transfer dönemi açıkken devredilmez (menajerin teklifleri sürüyor), dönem kapanınca yapılır. Devir işlem kaydına düşer. Kulüp sonra davetle yeni bir menajere verilebilir.
- **Grup davet bağlantısı (Halit kararı, 2026-12-03):** Admin tek kullanımlık davetin yanında bir grup bağlantısı da üretebilir: tek bağlantı WhatsApp grubuna atılır, süresi dolana kadar (`settings` › `auth.groupInviteTtlHours`, varsayılan 12 saat) bağlantıyı açan herkes kendi e-postası, adı ve şifresiyle üye olur. Kişi sayısı sınırı yoktur; admin bağlantıyı istediği an iptal eder, katılmış olanların hesabı kalır. Rol bağlantıyı üretirken seçilir: menajer (üye olunca kendi kulübünü kurar) ya da misafir. Grup bağlantısıyla yönetici olunmaz ve kulüp verilmez. E-posta zaten kayıtlıysa katılım reddedilir (şifresini unutan için tek kişilik bağlantı kullanılır). Bağlantının üretilmesi, iptali ve her katılım işlem kaydına düşer (e-posta yazılmaz).
- **Yönetici daveti (Halit kararı, 2026-12-03):** Admin tek kişilik davette hesap türü olarak "Yönetici" de seçebilir. Bağlantıyı kullanan kişi lig yöneticisi olur; kayıtlı biriyse rolü yöneticiye çıkar. İstenirse kulüp de verilir (yönetici aynı zamanda kulüp sahibidir). Yönetici admin panelini ilk açışta iki faktörlü doğrulamayı kurmak zorundadır. Davet ve rol değişikliği işlem kaydına düşer.
- **Takım silme ve çöp kutusu (Halit kararı, 2026-12-03):** Admin sahibi olmayan bir bot takımı gerekçe yazarak silebilir; yalnızca sezon başlamadan (bu sezon hiç lig ya da kupa maçı oynanmamışken). Sezon sürerken silme yoktur (ayrılan menajerin kulübü bota devredilir). Silinen takım kadrosu, tesisleri ve bütçesiyle çöp kutusuna gider ve yine yalnızca sezon başlamadan gerekçe yazılarak geri alınabilir (ad ya da kısaltma başka kulüpte değilse ve lig dolu değilse). Bekleyen bir davetin verdiği kulüp silinmez. Silme ya da geri almadan sonra bu sezonun fikstürü kalan takımlarla yeniden çekilir. İkisi de işlem kaydına düşer.
- **Bekleyen kulüpleri lige al (Halit kararı, 2026-12-08; sezon başladıktan sonra: kullanıcı isteği, 2026-12-09):** Admin, gerekçe yazıp sezon numarasını girerek sezona sonradan katılıp sırada bekleyen kulüpleri bu sezona alabilir. Bütçe, puan cezası, kadro ve transferler olduğu gibi kalır; yeni kulüplere sezon başı işleri (kadro, PAF, sözleşme, açılış bakiyesi, lig geliri) yapılır; iki lig oynanıyorsa 1. Lig'e girerler. İşlem kaydına düşer.
  - **Sezon başlamadıysa** (bu sezon hiçbir lig ya da kupa maçı kilitlenmemiş, oynanmamış ya da iptal edilmemişse): fikstür bütün kulüplerle yeniden çekilir; başlangıç günü ve kura tuzu aynı kalır (bkz. Fikstür kurası). Silinen maçlara oynanmış açık iddialar iade edilir.
  - **Sezon başladıysa:** oynanmış, kilitlenmiş ve iptal edilmiş maçlar ile kilidine bir saatten az kalmış maçlar yerinde kalır; herkes yine herkesle iki kez (bir iç saha, bir deplasman) oynar. Var olan maç silinmez. Normal maç günleri yerinde kalır ve yeni kulüp her maç gününde oynar: o gün boşta bir rakip yoksa rakibinin o günkü maçı bir **ek maç gününe** kayar (aynı maç, yalnızca günü değişir; iddiaları kalır). Kayan maçlar ve yeni kulübün normal günlere sığmayan maçları en az sayıda ek maç gününe dağıtılır; bir kulüp bir günde tek maç oynar. Ek günler `league.catchUpCron` (Pazar 22:00; Halit kararı 2026-12-13, Çarşamba maç günü oldu) adaylarından sezon boyunca eşit aralıkla seçilir; devre arasına ve bir kupa maçına `league.catchUpClashHours` (36) saatten yakın güne konmaz. Adaylar yetmezse (ör. ikinci yarıda katılımda) sezon, son maç gününden sonraki Pazar ve maç günleriyle uzar. Her maç günü (ek günler dahil) bir hafta sayılır: kalan haftalar tarih sırasıyla yeniden numaralanır. Takvim doğrulanabilir bir tohumla çekilir (sezonun kura tohumu, yeni kulüpler ve yerinde kalan son hafta); admin yeniden çekemez.
  - **Kupa (sezon başladıysa):** 1. turun hiçbir maçı kilitlenmemişse kupa kurası bütün kulüplerle yeniden çekilir; kilitlendiyse yeni kulüp bu sezon kupaya giremez.
  - **Ekran:** Lige almadan önce ne olacağı yazılır: kaç hafta yerinde kalır, kaç maç eklenir, kaç maçın günü değişir, kaç ek maç günü açılır, sezon uzar mı (ligin son maçı) ve kupa. Bekleyen kulüp yoksa ya da ligin kalan maçı yoksa seçenek kapalıdır ve nedeni yazılır (bekleyenler yeni sezonda girer).
- **Duyurular (Halit kararı, 2026-12-03):** Admin panelinden yazılan duyuru haber akışında herkese "Duyuru" olarak, "Lig yönetimi" imzasıyla görünür ve işlem kaydına düşer. Sunucuya giren her güncelleme yayından sonra bu yolla ilan edilir: neyin değiştiği ve kimi etkilediği yazılır.
- **Maçın saatini değiştirme (Halit kararı, 2026-12-03):** Admin oynanmamış bir maçı ileri bir saate erteleyebilir ya da daha erken bir saate öne alabilir; yeni saat gelecekte olmalıdır. Taktik kilidi yeni saate göre kayar. Değişiklik işlem kaydına düşer.
- **Maç iptali (Halit kararı, 2026-12-03):** Admin oynanmamış bir maçı gerekçe yazarak iptal eder ve iki yoldan birini seçer: **oynanmamış say** (maç fikstürde "İptal" görünür, kimse puan almaz) ya da **hükmen** (seçilen taraf 3-0 kazanmış sayılır ve puanını alır). Hükmen maç oynanmaz: olay, istatistik, tekrar, oyuncu gelişimi ve maç geliri yoktur. İki yolda da o maça oynanmış açık iddialar iade edilir. Oynanmış maç iptal edilmez (yeniden oynatılır). İptal işlem kaydına düşer.
- **Ligi yeniden başlat (Halit kararı, 2026-12-03):** Sezon sürerken admin, gerekçe yazıp sezon numarasını elle girerek ligi baştan başlatabilir. Bu sezonun bütün sonuçları ve puan tablosu silinir; sezon aynı numarayla, seçilen günden itibaren yeni fikstürle başlar. Kadrolar, bütçeler, transferler ve oyuncu gelişimi olduğu gibi kalır. Sezon içinde katılıp sırada bekleyen kulüpler de yeni fikstüre girer. Canlı maç varken yapılmaz. İşlem kaydına düşer.
- **Ligi iptal et (Halit kararı, 2026-12-03):** Sezon sürerken admin, gerekçe yazıp sezon numarasını elle girerek ligi iptal edebilir. Kalan bütün maçlar iptal edilir ve sezon şampiyonsuz kapanır: küme düşme, ödül töreni ve sezon sonu ödemesi olmaz. Oynanmış maçların sonuçları kayıtta kalır. Sırada bekleyen kulüpler sonraki sezona katılır. Canlı maç varken yapılmaz. İşlem kaydına düşer; ardından yeni sezon başlatılabilir.
  - **Ara dönem (Hamıbıra kararı, 2026-12-04):** Lig iptal edildikten sonra admin yeni sezonu başlatana kadar lig kapalıdır: maç oynanmaz, iptal edilen sezonun açılmamış transfer dönemleri silinir (o döneme konan oyuncular kulübünde kalır; yeni sezon kendi dönemlerini kurar). O an açık olan transfer dönemi süresini doldurur. Bu arada menajerler normalde sınırlı olan değişiklikleri sınırsız yapar: kulüp adı ve kısaltması, stadyum adı, iki renk, forma tipi, arma ve maskot. Ad ve kısaltma yine başka kulüpte olamaz, iki renk farklı olmalıdır. Ara dönemdeki arma ve maskot değişikliği sezonluk hakkı harcamaz. Kimlik değişiklikleri işlem kaydına düşer. Yeni sezon başlayınca olağan kurallar döner.
- **Yeni sezonun numarası (Halit kararı, 2026-12-04):** Yeni sezon formu sezon numarasını sorar; varsayılan bir sonraki numaradır. Son sezonlar iptal edildiyse admin iptal edilen en eski numaraya kadar geri dönebilir (ör. 1. ve 2. sezon iptal edildiyse yeni sezon yeniden 1 olabilir; arada iptal edilmemiş bir sezon varsa ondan öncesine dönülemez). Bu, son sezonu o numarayla yeniden başlatmak gibidir: geri dönülen sezonların maçları, sonuçları, puan tabloları, kupası, derbi gerginliği, haftanın golü ve ödül kayıtları silinir; son sezonun sezon sonu işleri (yaşlanma, emeklilik, sözleşme bitişi) çalışmaz. Bunun için iptal edilen sezonun sezon sonu işleri iptalde değil, yeni sezon bir sonraki numarayla başlatılınca çalışır. Kadrolar, bütçeler, yapılmış transferler ve oyuncu gelişimi olduğu gibi kalır; son sezonun gelişim ve bütçe kayıtları yeni numaraya taşınır, lig ortak geliri yeniden ödenmez. Sözleşme bitişleri, emeklilik duyuruları ve "bu sezon değişti" işaretleri (arma, maskot, altyapı) geri dönülen sezon sayısı kadar kaydırılır; böylece kimsenin sözleşmesi kısalmaz ya da uzamaz. Açık transfer dönemi sürer ve yeni sezonun dönemi sayılır; aynı türden eski dönemlerin satışları ona taşınır, diğer kayıtları silinir. Sonuçlanmış iddialar kalır, açıklar iade edilir. Bu kural, iptal edilen sezonun yeniden başlatılamayacağı önceki kararı (Hamıbıra, 2026-12-03, d) yalnızca yeni sezon formu için değiştirir. İşlem kaydı `season.start` (`reusedSeasons`).
- **Ligi sıfırla (Halit kararı, 2026-12-04):** Admin ligi baştan kurmak için her şeyi sıfırlayabilir. Gerekçe yazar ve onay için "SIFIRLA" yazar; canlı maç varken yapılmaz. Geri alınamaz (öncesinde gece yedeğinden dönülebilir).
  - **Kalanlar:** Hesaplar, şifreler, roller ve iki faktörlü doğrulama; menajerler kendi kulübünde kalır. Menajerli kulüplerin kimliği kalır: adı, kısaltması, renkleri, forma tipi, stadyum adı, arması, maskotu ve sloganı. Kara marketten alınan kozmetikler (takılı olanlar dahil), ayarlar (`settings`), bekleyen davetler ve işlem kaydı (işlem kaydı hiç silinmez; sıfırlama da yazılır).
  - **Silinenler:** Bütün sezonlar, maçlar, puan tabloları, kupa, play-off, ödüller, derbi gerginliği, haftanın golü, müze geçmişi ve haberler; bütün oyuncular (A takım ve PAF), antrenörler ve genç yetenek avcıları; taktikler ve antrenman ayarları; transfer dönemleri; bütçe hareketleri; iddialar, canlı bahisler ve troller (ayna dahil). Bot kulüpler (çöp kutusundakiler dahil) silinir.
  - **Başa dönenler:** Tesisler ve stadyum başlangıç seviyesine, bütçe açılış bütçesine (ilk sezondaki gibi 14 M €; sıfırlama anında yatar, 1. sezon başlarken ikinci kez yatmaz), arma ve maskot değiştirme hakkı yeniden açılır, her menajerin jetonu başlangıç miktarına (`betting.startBalance`) döner.
  - **Yeni kadro:** Her menajerli kulübe yeni kulüp kurulurken olduğu gibi yeni bir A takım üretilir; ilk 11 gücü herkes için aynıdır (Oyuncu modeli › Başlangıç A takımı kuralıyla; Halit kararı, 2026-12-05). PAF kadrosu ilk sezon başlarken kurulur.
  - **Sıfırlamadan sonra ara dönem (Halit kararı, 2026-12-04):** Admin 1. sezonu başlatana kadar lig kapalıdır (maç yok) ve ligi iptal etmedeki ara dönem kuralları geçerlidir: menajerler kulüp adı, kısaltma, stadyum adı, renkler, forma, arma ve maskotu sınırsız değiştirir, arma ve maskot hakkı harcanmaz. Ayrıca sıfırlama anında bir **transfer dönemi açılır**: olağan açık artırma kurallarıyla, lig havuzu dalgalar halinde çıkar. Dönem 1. sezon başlatılana kadar açık kalır (sabit 3 gün değil). Admin sezonu başlattığında dönemin olağan süresi (`auction.windowHours`) dolmuşsa dönem kapanır ve süren açık artırmalar o an sonuçlanır; dolmamışsa dönem olağan dönem gibi kalan dalgalarıyla bitişine kadar sürer (Halit kararı, 2026-12-12: dönemi açıp hemen sezonu başlatınca havuz boşa gidiyordu). Bu dönem 1. sezonun yaz dönemi sayılır; sezon başlatılırken ayrıca yaz dönemi kurulmaz (kış dönemi olağan takvimdedir).
  - Ardından admin yeni sezonu **1. sezon** olarak başlatır ve kaç bot ekleneceğini formdan seçer. İşlem kaydı `league.reset` (gerekçe, kalan kulüp sayısı, silinen bot sayısı).
- **Misafir (Halit kararı, 2026-12-02):** Admin davet bağlantısını "misafir" olarak da üretebilir. Misafir siteyi gezer (fikstür, puan tablosu, maçlar, canlı izleme, haberler) ama kulübü olmaz ve takım yönetemez; misafir davetinde kulüp seçilemez.
  - **Jeton:** Menajerler gibi 1000 jetonla başlar (`betting.startBalance`) ve iddia oynar. Kendi maçı olmadığı için "kendi maçı" kısıtı ona uygulanmaz.
  - **Favori takım:** Ligden bir takımı favori seçer. Favorisinin kazandığı maçta 1500, berabere kaldığı maçta 1000, kaybettiği maçta 600 jeton alır (menajerlerle aynı `betting.winReward` / `drawReward` / `lossReward`). Favorisini istediği zaman değiştirebilir; bir maçın ödülü, o maçın taktik kilidi anında (maça 1 saat kala) favorisi olan takıma göre verilir.
  - **Kara market:** Yalnızca kişisel kozmetik alır (avatar, çerçeve, profil arka planı, isim rengi). Kulüp eşyası (amblem süsü, kulüp teması, pankart) alamaz, trol ve savunma (ayna) yapamaz.
  - **Menajer olmak:** Admin misafire kulüplü bir davet üretirse kişi şifresini belirlediğinde o kulübün menajeri olur; jetonu kalır, favorisi silinir. Yönetici ya da kulübü olan biri misafir yapılamaz.
- **Doğrulanabilir maçlar (commit-reveal):** Maçtan önce seed'in hash'i yayımlanır, maçtan sonra seed açıklanır. İsteyen herkes maçı yeniden oynatıp aynı sonucu alır.
  - **Girdi taahhüdü (Hamıbıra kararı, 2026-12-01):** Maç oynatılırken (yayında başlamadan az önce) maçın girdisi dondurulur (taktik kilidi yok, Halit kararı 2026-12-05; `league.tacticLockMinutes` 0): iki takımın kadrosu (yalnızca görünen özellikler), taktiği ve motor ayarları. Girdinin özeti (seed ile tuzlanmış sha256) hemen yayımlanır; maç tam bu girdiyle oynanır, kilitten sonraki hiçbir değişiklik maçı etkilemez. Maçtan sonra seed ve girdi birlikte açıklanır; isteyen iki özeti yeniden hesaplar ve maçı aynı motor sürümüyle yeniden oynatır.
- **Otomatik denetim (kullanıcı isteği, 2026-12-09):** Sunucu saatte bir ligin özetini alır (mevkiye göre ortalama MY, oyuncu fiyat endeksi, maaş ve bütçe toplamı, oyuncu başına MY) ve bir öncekiyle karşılaştırır. Bir güncellemeyle ya da hatayla beklenmedik büyük bir sıçrama olursa (mevki ortalama MY 1,5, fiyat endeksi %10 ya da tek oyuncunun MY'si 6 değişirse) adminlerin mesaj kutusuna "Denetim" mesajı düşer. Eşikler `settings` › `audit.pulse` (öneri; Hamıbıra onayı, 2026-12-09). Ayrıca CI, bu belgede adı geçen ayarların kodda var olduğunu denetler.
- **Şike tespiti (kullanıcı kararı, 2026-12-08):** Bilerek kaybetmeyi (şike) yakalamak için sunucu her lig maçına bir şüphe puanı verir, menajerler şike iddiasında bulunabilir, admin maçı tarar ve ceza verir. "Bu maç adil mi?" yalnızca motorun dürüst çalıştığını doğrular; şikeyi yakalamaz. Bütün eşik ve ağırlıklar `settings` › `matchFixing.*` içindedir (Halit'in Claude'unun önerisi; Hamıbıra onayı, 2026-12-09).
  - **Şüphe puanı (0–100):** Her lig maçı bittiğinde sunucuda, maçın kilitlenen girdisinden ve canlı taktik değişikliklerinden her menajerli kulüp için ayrı hesaplanır (bot kulüp, kupa, play-off, dostluk ve Salı Turnuvası maçı puanlanmaz). İşaretler:
    - **Kadro gücü düşüşü:** "En iyi 11", girdideki oynayabilecek oyunculardan (sakat ve cezalılar zaten girdide yoktur) kondisyonu en az 80 olanlarla otomatik dizilimin kurduğu 11'dir. Sahadaki 11'in yuva gücü ortalaması (mevki cezası dahil) en iyi 11'inkinden ne kadar düşükse: ilk 3 güç farkı serbest, sonrası her güç farkı 5 puan, en çok 40.
    - **Mevkisi dışında oynayan:** Sahadaki 11'de kendi mevkisinden uzak (mevki cezası en az 12) yuvada oynayan her oyuncu 8 puan; kaleci yuvasında saha oyuncusu ya da sahada kaleci 20 puan; en çok 30.
    - **Aşırı pasif taktik:** Pasiflik değeri oyun anlayışı + pres yoğunluğudur (2–10). Menajerin son 5 lig maçının ortalamasından (5 maç yoksa olanlar; hiç yoksa 6) bu maçın en düşük değeri (kilitteki taktik ve canlı değişiklikler) çıkarılır: ilk 1 serbest, sonrası her birim 8 puan, en çok 24.
    - **Zayıflatan canlı değişiklik (Halit isteği, 2026-12-14):** Menajerin canlı maçta yaptığı her oyuncu değişikliğinde giren oyuncu, çıkanın yuvasında çıkandan ne kadar zayıfsa (yuva gücü, mevki cezası dahil): değişiklik başına ilk 3 güç farkı serbest, sonrası her güç farkı 3 puan, en çok 30 (`matchFixing.liveSubs`, öneri). Sakatlanıp çıkan oyuncunun değişikliği sayılmaz. Mevki işareti de canlı kurulan dizilişlere bakar (kilitteki ve canlı dizilişlerin en kötüsü). İstisnalar bu puanı da yarıya indirir.
    - **Kendi takımına karşı iddia:** Menajer bu maçta rakibin kazanmasına ya da kendi takımının kazanmadığı bir skora iddia (maç öncesi ya da canlı) oynadıysa 30 puan.
    - **Başkasının iddiası:** Başka kişiler bu takımın kaybına (rakip kazanır ya da kaybettiği bir skor) toplam en az 500 jeton yatırdıysa 10 puan.
    - **Bağlam** (yalnızca kadro, mevki ya da taktik işaretlerinden puan geldiyse eklenir): rakip şampiyonluk ya da küme yarışındaysa (sezonun ikinci yarısında rakibin lidere ya da kendi liginin son sırasına uzaklığı en çok 3 puan) 10 puan; son 30 günde iki kulüp arasında dengesiz bir takas ya da kiralama olduysa (bir tarafın değeri diğerinin en az 2 katı) 15 puan.
  - **İstisnalar:** Aşağıdakilerin her biri kadro gücü ve mevki puanını yarıya indirir (birden fazlası çarpılır): A takımdan en az 3 oyuncu sakat ya da cezalı; kulübün 2 gün içinde (önce ya da sonra) kupa ya da Salı Turnuvası maçı var; kulübün sezon hedefi "Gençlere süre". Kondisyonu düşük oyuncuyu dinlendirmek zaten işaret değildir (en iyi 11'e girmez).
  - **Kırmızı bülten:** Puan 50'yi geçerse bütün adminlerin mesaj kutusuna kırmızı bülten düşer ve telefon bildirimi gider (gece sessizliğinde ertelenir). Admin panelinde **"Şüpheli maçlar"** listesi vardır: puanı en az 30 olan maçlar ve şike iddiaları, en yenisi üstte, durumuyla (açık, temiz, ceza verildi). Puan ve bülten **otomatik olarak herkese açılmaz**. Bülten ve iddia işlem kaydına yazılır, ama işlem kaydında yalnızca adminler görür (suçlama henüz karar değildir); admin kararları (temiz, ceza, kupon iptali) herkese açıktır.
  - **Şike iddiası:** Menajer oynanmış bir lig maçı için kısa bir gerekçeyle (10–300 karakter) şike iddiasında bulunur; **kendi kulübünün maçı için iddiada bulunamaz**, başka kulüplerin maçları için bulunabilir (Halit kararı, 2026-12-18); sezonda en çok 3 iddia (`matchFixing.claimsPerSeason`), aynı maç için bir kez. İddia admin kuyruğuna düşer ve bütün adminlere kırmızı bülten olarak gider. Admin iddiayı karara bağlar (yerinde ya da yersiz, kısa notla); iddia eden menajer kararı mesaj kutusunda görür.
  - **Detaylı tarama (admin ekranı):** Oynatılan dizilim ile en iyi dizilim yan yana, işaret işaret puan dökümü, menajerin son 5 lig maçının taktikleri (oyun anlayışı, pres, formasyon), maça oynanan iddialar (kim, ne, kaç jeton), iki kulüp arasındaki takaslar ve **karşı-olgu simülasyonu**: motor deterministik olduğu için maç, aynı girdiyle hem oynatılan dizilimle hem en iyi dizilimle 200'er farklı tohumla oynatılır; kulübün kazanma ihtimali yan yana gösterilir (ör. "%55 → %12"). Simülasyon admin isteyince iş kuyruğunda hesaplanır (maç günü işi, dakikada bir maç).
  - **Cezalar ("Şike cezaları" bölümü):** Admin bir maç için kulübe şu cezaları ayrı ayrı ya da birlikte verir; her biri gerekçe ister ve işlem kaydına düşer:
    - **Puan silme:** 1–30 puan, puan tablosunda ceza işaretiyle (kredi cezası gibi).
    - **İdari para cezası:** 0,1–20 M €, kulüp bütçesinden bütçe hareketi olarak ("Şike cezası"); bütçe eksiye düşebilir.
    - **Kuponları iptal et:** O maçı içeren bütün kuponlar ve canlı bahisler iptal edilir. Maç iptalindeki kuralla aynı: maçın seçimi geçersiz (oran 1) sayılır ve kupon kalan seçimleriyle yeniden hesaplanır; tek maçlık kupon ve canlı bahiste yatırılan jeton iade edilir. Eski ödeme ile yenisi arasındaki fark cüzdana yazılır: o maçtan kazanılan jetonlar geri alınır, harcanmışsa cüzdan **eksiye düşer** (eksi cüzdanla iddia oynanmaz, kara market alınamaz). Kombine kupon yalnızca bu maç yüzünden yandıysa kalan seçimleri tuttuğu için ödeme alır (iptalin doğal sonucu). İşlem bir maç için bir kez yapılır.
    - **Moral cezası:** Kulübün sonraki 3 lig maçında moral düşük sayılır (bütün oyunculara −0,25; `matchFixing.moralePenalty`).
    - **Taraftarsız maç (Halit isteği, 2026-12-14):** Kulübün cezadan sonraki iç saha lig maçı seyircisiz oynanır (`matchFixing.closedDoorMatches`, öneri 1): bilet geliri yok, ev sahibi avantajı yok. Deplasman, kupa ve dostluk maçları etkilenmez.
    - **Herkese duyuru:** Ceza haber akışında "Şike" haberiyle, lig yönetimi imzasıyla, ağır ve hafif trol bir dille ilan edilir; admin isterse kendi cümlesini ekler.
  - **İnceleme sonucunu duyurma (Halit isteği, 2026-12-14):** Admin vakayı temiz sayarken ya da şike iddiasını karara bağlarken sonucu haber akışında duyurabilir (varsayılan açık): "Şike" haberi lig yönetimi imzasıyla, adminin notuyla. İddia kararının haberinde iddia edenin adı yazılmaz.
  - Admin **kendi kulübünün maçında** ceza veremez ve o maçla ilgili iddiayı karara bağlayamaz (başka bir admin yapar). Tek admin varsa karar bekler.
- **Zincirleme kayıt (yayım yeri Halit kararı, 2026-12-07):** Maç sonuçları, açık artırma satışları, takaslar ve bütçe hareketleri gün gün mühürlenir: her gece (lig saatiyle `settings` › `seal.rules.hour`, 04:00'ten sonra) bir önceki günün kayıtlarının özetleri ve bir önceki günün mührü tek bir hash'e bağlanır. Mühür haber akışında **"Günün mührü"** olarak yayımlanır ("Lig kâtibi" imzasıyla; kaydı olmayan gün mühürlenir ama haber yazılmaz). Herkes `/api/seals/<gün>` ile o günün kayıt özetlerini alıp mührü yeniden hesaplayabilir; bütçe hareketlerinin yalnızca özeti yayımlanır (kulübün sahibi kendi hareketinin özetini bulabilir). Sonradan değişen bir kayıt (ör. yeniden oynatılan maç) o günün mührünü tutturmaz. Mühür tablosu yalnızca eklenir (veritabanı değiştirmeyi ve silmeyi reddeder); ligi sıfırlamak mühürleri silmez. Zincir başlarken geçmiş günler geriye doğru doldurulmaz. Mühür saati önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09).
- **Adalet testi:** Takım kimlikleri değiştirilerek oynatılan binlerce maçta sonuç dağılımı değişmemelidir.

## Teknik notlar

- Mobil öncelikli tek web uygulaması (PWA). Butonlar en az 44 px; taktik ekranında telefonda dokun-seç, masaüstünde sürükle-bırak; geniş tablolar telefonda karta dönüşür.
- Gizli değerler (PO, GK, yaşlanma profili) asla arayüze gönderilmez. API sadece hesaplanmış aralığı döner.
- Yayın (deploy) repo dışında, admin tarafından yapılır. Repoda yayınla ilgili hiçbir şey yoktur.
- **E-posta (Halit kararı, 2026-12-04):** Sunucu ligin kendi Gmail hesabından SMTP ile e-posta gönderir. Hesap bilgileri ve uygulama şifresi yalnızca sunucunun ortam değişkenlerinde durur (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`); repoda ve veritabanında olmaz. Tanımlı değilse e-posta kapalıdır, oyun etkilenmez. Gönderilenler:
  - **Şifre sıfırlama:** Giriş ekranında "Şifremi unuttum"; e-postaya tek kullanımlık, süreli bir bağlantı gider. Kayıtlı olmayan e-posta için de aynı cevap verilir (kimin üye olduğu anlaşılmasın).
  - **Davetler:** Tek kişilik davet bağlantısı istenirse e-postayla da gönderilir.
  - **Hatırlatmalar:** Taktik kilidinden önce kaydedilmiş taktik yoksa, teklifin geçildiğinde, transfer dönemi ya da yeni dalga açıldığında.
  - **Duyurular:** Admin duyurusu e-postayla da gider.
  - Şifre sıfırlama ve davet dışındaki e-postaları her kullanıcı profilinden türüne göre kapatabilir. Gmail'in günlük gönderim sınırına takılmamak için hatırlatmalar birleştirilir (aynı saatte tek e-posta).
  - **Bildirimler (kullanıcı isteği, 2026-12-07):** takıma gelen ve giden oyuncu (açık artırmada kazanılan, satılan ya da satılmayan, takasla gelen ve giden), günlük antrenman raporu (gelişen oyuncular), takas ve dostluk maçı teklifleri (gelen, kabul, ret, geri çekme), analistin maç sonu raporu. Hatırlatmalar gibi birleşir.
- **Telefon bildirimi (kullanıcı isteği, 2026-12-07; sayılar Hamıbıra onayı, 2026-12-09):** Uygulama (PWA) tarayıcının bildirim sistemiyle (Web Push) telefona ve masaüstüne bildirim gönderir. Anahtarlar yalnızca sunucunun ortam değişkenlerindedir (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`); tanımlı değilse bildirim kapalıdır, oyun etkilenmez.
  - **İzin:** Kullanıcı Hesabım sayfasından cihaz başına açar ve kapatır; izin sorusu yalnızca kullanıcı düğmeye basınca çıkar. iPhone'da uygulamanın ana ekrana eklenmiş olması gerekir; sayfa bunu söyler.
  - **Ne gider:** Maçına 15 dakika kala (`push.matchLeadMinutes`) ve mesaj kutusuna düşen her mesajda (kullanıcı isteği, 2026-12-08): taktik hatırlatması, teklifin geçilmesi, açık artırma sonucu (kazandın, oyuncun satıldı ya da satılmadı) ve diğer kadro hareketleri, transfer dönemi, antrenman raporu, analistin maç raporu, takas, kiralama ve dostluk maçı teklifi geldiğinde ya da cevaplandığında, kulübüne trol yapıldığında, Salı Turnuvası kaydı kapanmadan 1 saat önce ve admin duyurusunda.
  - **Dalga bitiyor (kullanıcı isteği ve kararı, 2026-12-09):** Transfer dalgasının açık artırmalarının bitmesine 10 dakika kala (`push.waveEndingLeadMinutes`) kulübü olan herkese bir kez "N. dalga bitiyor" bildirimi gider: kaç oyuncunun açık artırması bittiği yazar. Önde olan da son dakikada geçilebildiği için teklif verip vermediğine bakılmaz. Son dakika uzatması ikinci bildirim göndermez; oyuncusu kalmamış dalga için gitmez. Yalnızca telefona gider (mesaj kutusuna düşmez).
  - **Ses odası (kullanıcı isteği, 2026-12-08):** Boş bir ses odasına (lig ya da maç odası) biri girince herkese (giren hariç) "X ses odasında" bildirimi gider; oda doluyken giren için gitmez. Aynı oda için en fazla 30 dakikada bir (`push.voiceCooldownMinutes`). Bildirim 5 dakikadan eskiyse gitmez (giren çıkmış olabilir).
  - Türler Hesabım'dan ayrı ayrı kapatılır (e-posta tercihleriyle aynı adlar); yeniler dahil hepsi varsayılan açıktır.
  - **Sınır:** Kişi başına saatte en çok 4 bildirim (`push.maxPerHour`); fazlası mesaj kutusunda kalır. Gece 01:00–08:00 arasında (lig saati; `push.quietHours`) yalnızca maç bildirimi gider; gece düşen diğer bildirimler silinmez, sessiz saat bitince (08:00) gider, saatlik sınır geçerlidir (kullanıcı isteği, 2026-12-08). Ses odası, Salı Turnuvası ve dalga bitiyor bildirimi bayatlayacağı için ertelenmez. **Sessiz saat 01:00'de başlar (kullanıcı kararı, 2026-12-10):** önce 00:00'da başlıyordu ve kış dönemi dalgalarının gece 01:00'deki bitişi için 00:50 "dalga bitiyor" bildirimi gitmiyordu; artık gider. Bildirim metninde gizli değer ve başkasına ait özel bilgi olmaz; dokununca ilgili sayfa açılır.
  - Geçersiz olan cihaz kaydı (uygulama silinmiş, izin geri alınmış) ilk hatada silinir.
- **Mesaj kutusu (kullanıcı isteği, 2026-12-07):** Her kullanıcının sitede bir mesaj kutusu vardır (üst menüde zarf, okunmamış sayısıyla). E-postayla giden her şey (şifre sıfırlama ve davet hariç) buraya da düşer; e-posta kapalı ya da türü kapatılmış olsa bile kutu dolar. Mesaja dokununca okundu olur ve ilgili sayfa açılır; hepsi tek seferde okundu yapılabilir. Menajer mesajı tek tek ya da okunmuşların hepsini silebilir (kullanıcı isteği, 2026-12-08; geri alınamaz). Mesajlar `settings` › `inbox.keepDays` (60) gün sonra silinir. Saklama süresi önerildiği gibi kaldı (Hamıbıra onayı, 2026-12-09).

## Açık sorular

- [x] Maç günleri ve saatleri: haftada üç, Pazartesi, Çarşamba ve Cuma 22:00 (Halit kararı, 2026-12-13; önce haftada bir, Cuma).
- [ ] Potansiyel aralığı önerisi (hocanın özelliğine göre daralan aralık) uygun mu?
- [ ] Açık artırmada en yüksek teklifi kimin verdiği gizli mi kalsın, açık mı?
- [ ] Son 3 takıma erken teklif hakkı verilsin mi?
- [ ] Lig ilk sezonda kaç kullanıcıyla başlayacak, kaç bot gerekecek?
- [x] Spiker hangi modelle yazacak? Sağlayıcı OpenRouter (karar, 2026-12-02). Karar (Hamıbıra, 2026-12-09): rutin metinde Claude Haiku 5.5, öne çıkan içerikte Claude Sonnet 5.5, sınır ayda 3 $ (bkz. Yapay zeka spiker › Aylık harcama sınırı). OpenRouter fiyatları (2026-12-09; milyon belirteç başına giriş / çıkış): Haiku 5.5 0,10 $ / 0,50 $, Sonnet 5.5 2 $ / 10 $. Türkçe anlatım kalitesi yan yana ölçülmedi; istenirse `ai:compare` ile bakılır.
- [x] Zincirleme kaydın günlük hash'i nerede yayımlanacak? Karar (Halit, 2026-12-07): haber akışında "Günün mührü" (WhatsApp grubuna otomatik gönderim araştırıldı, bırakıldı; bkz. Troll bot).
