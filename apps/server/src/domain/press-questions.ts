/**
 * Basın toplantısı soru havuzu (GAME_DESIGN › Basın toplantısı). Halit kararı (öneri): sorular
 * şimdilik kalıplardan seçilir, ileride spiker yazabilir. Her sorunun sakin, sert ve trol birer
 * hazır cevabı vardır. `{rakip}` sıradaki rakibin, `{kulüp}` kulübün adıyla doldurulur.
 *
 * Kalıbın kimliği (dizideki sırası) kayda yazılır: yeni kalıp yalnızca SONA eklenir, var olan
 * silinmez (eski kayıtlar başka soruya işaret etmesin); kullanılmayacaksa `retired` yapılır.
 */
export interface PressTemplate {
  text: string;
  calm: string;
  harsh: string;
  troll: string;
  retired?: boolean;
}

export const PRESS_TEMPLATES: readonly PressTemplate[] = [
  {
    text: "{rakip} maçı öncesi takımınız hakkında ne söylemek istersiniz?",
    calm: "Hazırlıklarımızı yaptık, sahada elimizden geleni vereceğiz.",
    harsh: "{rakip} bu hafta kimle oynadığını anlayacak.",
    troll: "{rakip} mı? Önce adını doğru yazmayı öğrensinler, sonra konuşuruz.",
  },
  {
    text: "Son haftalardaki performansınızı nasıl değerlendiriyorsunuz?",
    calm: "İyi ve kötü anlarımız oldu, her maçtan bir şey öğreniyoruz.",
    harsh: "Yeterli değil. Oyuncularım bunu biliyor, bu hafta göreceğiz.",
    troll: "Performans mı? Biz sanat yapıyoruz, skorlar sadece ayrıntı.",
  },
  {
    text: "{rakip} cephesi taktiğinizi çözdüklerini söylüyor. Yorumunuz?",
    calm: "Herkes kendi işine baksın, biz kendi planımıza odaklıyız.",
    harsh: "Çözdülerse sahada gösterirler. Ben pek sanmıyorum.",
    troll: "Benim taktiğimi ben bile çözemedim, onlar nasıl çözsün?",
  },
  {
    text: "Taraftarlarınıza bu maç için bir mesajınız var mı?",
    calm: "Desteğiniz bizim için çok değerli, birlikte kazanacağız.",
    harsh: "Tribünler dolsun, bu maç bizim maçımız.",
    troll: "Gelirken börek getirin, ilk yarı uzun sürebilir.",
  },
  {
    text: "Kadroda sakat ya da cezalı oyuncu var mı, kimlerle başlayacaksınız?",
    calm: "Son kararı maç günü vereceğiz, herkes hazır olmalı.",
    harsh: "Kim sahaya çıkarsa çıksın, herkes savaşacak.",
    troll: "On bir kişiyle başlamayı düşünüyoruz, sürpriz olmasın.",
  },
  {
    text: "{rakip} bu sezon çok formda görünüyor. Sizi korkutuyor mu?",
    calm: "Saygı duyuyoruz ama kendi oyunumuza güveniyoruz.",
    harsh: "Form geçicidir. Cumartesi gecesi formları da geçecek.",
    troll: "Korkutan tek şey kantindeki tost fiyatları.",
  },
  {
    text: "Bu maç için hedefiniz nedir, tek puan sizi mutlu eder mi?",
    calm: "Her maça kazanmak için çıkıyoruz, sonucu saha belirleyecek.",
    harsh: "Tek puan bize yetmez. Üç puan için geldik.",
    troll: "Puan mı? Biz bu maçta prestij topluyoruz, puanı sonra hesaplarız.",
  },
  {
    text: "Hakem atamasıyla ilgili bir endişeniz var mı?",
    calm: "Hakemlerimize güveniyoruz, işlerini en iyi şekilde yapacaklarından eminim.",
    harsh: "Adil yönetilirse sorun yok. Gerisini maçtan sonra konuşuruz.",
    troll: "Hakem kim olursa olsun, düdüğü kendisi getirsin yeter.",
  },
  {
    text: "Soyunma odasında huzursuzluk olduğu konuşuluyor. Doğru mu?",
    calm: "Takımımız bir aile, küçük tartışmalar her ailede olur.",
    harsh: "Bu dedikoduları kim çıkarıyorsa sahada cevabını alacak.",
    troll: "Huzursuzluk yok, sadece klimanın derecesinde anlaşamıyoruz.",
  },
  {
    text: "{rakip} teknik ekibi sizi hafife alıyor gibi. Ne dersiniz?",
    calm: "Herkes istediğini düşünebilir, biz işimize bakarız.",
    harsh: "Hafife alsınlar, bize daha çok yarar.",
    troll: "Hafife alsınlar ki maçtan sonra ağır gelsin.",
  },
  {
    text: "Hücum hattınız son maçlarda pek gol bulamadı. Çözüm ne?",
    calm: "Pozisyona giriyoruz, goller gelecek. Sabırlıyız.",
    harsh: "Forvetlerim bu hafta ya gol atacak ya kulübede oturacak.",
    troll: "Kaleyi biraz büyütmeleri için federasyona dilekçe yazdık.",
  },
  {
    text: "Savunmada son haftalarda çok gol yediniz. Neyi değiştireceksiniz?",
    calm: "Hatalarımızı çalıştık, daha dikkatli olacağız.",
    harsh: "Bu hafta kalemize kimse yaklaşamayacak.",
    troll: "Kaleciye bu hafta iki eldiven verdik, bakalım fark edecek mi.",
  },
  {
    text: "Gençlere bu maçta şans vermeyi düşünüyor musunuz?",
    calm: "Hazır olan her oyuncu forma şansı bulabilir.",
    harsh: "Forma kimseye hediye değil, isteyen antrenmanda kapsın.",
    troll: "Gençler hazır ama önce ödevlerini bitirmeleri lazım.",
  },
  {
    text: "{rakip} taraftarı stadı doldurmaya hazırlanıyor. Baskı hissediyor musunuz?",
    calm: "Futbolun güzelliği bu, oyuncularım böyle atmosferleri sever.",
    harsh: "Bağırsınlar, maç bitince sessizliği daha iyi duyarlar.",
    troll: "Stat dolarsa güzel, büfeciler de kazansın.",
  },
  {
    text: "Bu maçı kaybederseniz koltuğunuz sallanır mı?",
    calm: "Kaybetmeyi düşünmüyoruz, odağımız tamamen maçta.",
    harsh: "Koltuğumu düşünen başkasının koltuğunu düşünsün.",
    troll: "Koltuğum zaten sallanıyor, ayağı kırık. Yenisini istedik.",
  },
  {
    text: "{kulüp} bu sezon şampiyonluk adayı mı?",
    calm: "Maç maç ilerliyoruz, sezon sonunda konuşuruz.",
    harsh: "Adayız. Kabul etmeyen tabloya baksın.",
    troll: "Şampiyonluk adayıyız, adaylık başvurusunu dün yaptık.",
  },
  {
    text: "Kaptanınızla ilgili transfer söylentileri var. Takımda kalacak mı?",
    calm: "Kaptanımız bizimle, söylentilere kulak asmıyoruz.",
    harsh: "Kaptanımı isteyen önce bütçesine baksın.",
    troll: "Kaptan kalıyor, zaten kimse kaptan kol bandını geri vermek istemez.",
  },
  {
    text: "Taktik dizilişinizde değişiklik yapacak mısınız?",
    calm: "Rakibe göre küçük ayarlar yapabiliriz, ana planımız belli.",
    harsh: "Kimseye göre değişmeyiz. {rakip} bize uysun.",
    troll: "Diziliş sürpriz, ben de maç günü öğreneceğim.",
  },
  {
    text: "{rakip} ile geçen karşılaşmanızı hatırlıyor musunuz?",
    calm: "Her maç ayrı bir hikâye, geçmişe değil bu haftaya bakıyoruz.",
    harsh: "Hatırlıyoruz. Bu hafta hesabı kapatacağız.",
    troll: "Hatırlamıyorum, sanırım o gün maç yerine dizi izliyordum.",
  },
  {
    text: "Oyuncularınızın kondisyonu yoğun fikstüre dayanabilecek mi?",
    calm: "Rotasyonla yükü dağıtıyoruz, sağlık ekibimiz iyi çalışıyor.",
    harsh: "Yorgunluk bahane değil. Sahaya çıkan koşacak.",
    troll: "Kondisyon tamam, çay ocağındaki merdivenleri her gün çıkıyoruz.",
  },
  {
    text: "Duran toplarda son maçlarda zorlandınız. Bu hafta neler çalıştınız?",
    calm: "Duran topları ayrıntılı çalıştık, daha iyi olacağız.",
    harsh: "Bu hafta duran toplarda bize gol atan kendini şanslı saysın.",
    troll: "Duran toplarda yeni bir plan var: topu hiç durdurmayacağız.",
  },
  {
    text: "Bütçe kısıtları kadro kurmanızı zorlaştırıyor mu?",
    calm: "Elimizdeki imkânlarla en iyisini yapmaya çalışıyoruz.",
    harsh: "Parayla futbol oynanmıyor. Bunu sahada göstereceğiz.",
    troll: "Bütçe kısıtlı ama hayallerimiz sınırsız, onları da maaşa saydık.",
  },
  {
    text: "{rakip} karşısında favori kim sizce?",
    calm: "Futbolda favori olmaz, sahada iyi oynayan kazanır.",
    harsh: "Favori biziz. Kâğıt üstünde de, sahada da.",
    troll: "Favori hakem. Maçın en çok koşan adamı o olacak.",
  },
  {
    text: "Son olarak, bu maçı tek kelimeyle nasıl özetlersiniz?",
    calm: "Mücadele.",
    harsh: "Galibiyet.",
    troll: "Börek.",
  },
];
