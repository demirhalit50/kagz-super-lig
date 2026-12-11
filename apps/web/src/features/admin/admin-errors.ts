import { ApiRequestError } from "@kagz/shared";

const MESSAGES: Record<string, string> = {
  season_in_progress: "Sezon bitmeden yeni sezon başlatılamaz.",
  season_not_reusable:
    "Bu sezon numarası seçilemez: yalnızca iptal edilen son sezonların numarası yeniden kullanılır.",
  invalid_season: "Bu sezon numarası seçilemez. Sayfayı yenileyip tekrar dene.",
  fixture_not_postponable: "Oynanmış ya da canlı maç ertelenemez.",
  fixture_not_played: "Yalnızca oynanmış maç yeniden oynatılır.",
  fixture_not_replayable: "Biten sezonun maçı yeniden oynatılamaz.",
  invalid_value: "Bu değer bu ayar için geçersiz.",
  forbidden: "Bu işlem için yönetici olmalısın.",
  totp_required: "Admin işlemleri için doğrulama kodu gerekiyor. Admin sayfasında kodu gir.",
  totp_setup_required: "Önce Admin sayfasında iki faktörlü doğrulamayı kur.",
  no_changes: "Hiçbir alan değişmedi.",
  invalid_divisions: "Lig dağılımı geçersiz: her kulüp bir ligde, her ligde en az 2 kulüp olmalı.",
  club_not_managed: "Bu kulübün menajeri yok; zaten bot.",
  transfer_window_open: "Transfer dönemi açıkken kulüp devredilemez. Dönem kapanınca dene.",
  club_name_taken: "Bu ad ya da kısaltma başka bir kulüpte var.",
  league_full: "Lig dolu: kulüp sınırına ulaşıldı (Ayarlar › league.maxClubs).",
  club_not_bot: "Yalnızca sahibi olmayan bot takım silinebilir.",
  club_reserved:
    "Bu kulüp için bekleyen bir davet var. Bağlantı kullanılınca ya da süresi dolunca dene.",
  season_started:
    "Sezon başladı: bu işlem yalnızca sezonun hiçbir maçı kilitlenmeden (oynanmadan) yapılır.",
  no_joining_clubs: "Sırada bekleyen kulüp yok.",
  fixture_not_cancellable: "Yalnızca oynanmamış maç iptal edilir; oynanmış maçı yeniden oynat.",
  season_mismatch: "Sezon değişmiş. Sayfayı yenileyip tekrar dene.",
  match_live: "Şu an canlı bir maç var. Maç bitince tekrar dene.",
  auction_open: "Zaten açık bir transfer dönemi var.",
  no_open_auction: "Açık bir transfer dönemi yok (ya da zaten erken kapatıldı).",
  shirt_number_taken: "Bu forma numarası o kulüpte başka bir oyuncuda.",
  matchday_finished: "Bu günün bütün maçları bitti; hız değiştirilemez.",
  invalid_speed: "Bu hız seçilemez (Ayarlar › live.adminSpeeds).",
  own_club_match: "Kendi kulübünün maçında karar veremezsin; başka bir admin karar verir.",
  bets_already_cancelled: "Bu maçın kuponları zaten iptal edildi.",
  no_penalty: "En az bir ceza seç.",
  claim_decided: "Bu iddia zaten karara bağlandı.",
  provider_key_missing: "Bu sağlayıcının API anahtarı sunucuda tanımlı değil; spiker açılamaz.",
};

/** Admin işlemi hatasını Türkçe cümleye çevirir. */
export function adminErrorMessage(err: unknown): string | null {
  if (!err) return null;
  if (err instanceof ApiRequestError) {
    const known = MESSAGES[err.code];
    if (known) return known;
    if (err.status === 400) return "Girdiğin değerleri kontrol et.";
  }
  return "İşlem yapılamadı. Tekrar dene.";
}
