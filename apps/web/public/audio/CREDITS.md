# Ses dosyaları: kaynaklar ve lisanslar

Hepsi **CC0 1.0** (kamu malı): repoda tutulabilir, isim vermek zorunlu değil; teşekkür için yazıldı. Lisanslar 2026-12-09'da OpenGameArt sayfalarından kontrol edildi.

| Dosya                    | Kaynak                                                                                                              | Lisans |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------ |
| `music/funked-up.mp3`    | Joth: [Funked Up](https://opengameart.org/content/funked-up)                                                        | CC0    |
| `music/drive.mp3`        | Zane Little Music: [Drive](https://opengameart.org/content/drive-0)                                                 | CC0    |
| `music/hella-bumps.mp3`  | The Cynic Project / pixelsphere.org: [Hella Bumps](https://opengameart.org/content/hella-bumps-menu-music)          | CC0    |
| `music/action-track.mp3` | LushoGames: [Action Track](https://opengameart.org/content/action-track)                                            | CC0    |
| `sfx/applause.mp3`       | eXpl0it3r: [Applause in a large hall or church](https://opengameart.org/content/applause-in-a-large-hall-or-church) | CC0    |

Tribün uğultusu, gol coşkusu ve hakem düdüğü dosya değildir: tarayıcıda Web Audio ile üretilir (`apps/web/src/lib/audio/synth.ts`).

## Nasıl hazırlandı

Müzikler ffmpeg ile iki geçişte −16 LUFS'a eşitlendi (`loudnorm`, gerçek tepe −1,5 dB), etiketler silindi ve 96 kbps stereo MP3'e kodlandı:

```bash
ffmpeg -i <kaynak> -af "loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=…:measured_TP=…:measured_LRA=…:measured_thresh=…:offset=…:linear=true" -ar 44100 -ac 2 -b:a 96k -map_metadata -1 music/<ad>.mp3
```

Alkış, kaynağın 1. saniyesinden 8 saniyelik bir dilimdir (yumuşak giriş ve çıkış, tek kanal, 64 kbps):

```bash
ffmpeg -ss 1 -t 8 -i applause-clapping-church-crowd-immersive.wav -af "afade=t=in:d=0.4,afade=t=out:st=5.5:d=2.5,volume=6dB,alimiter=limit=0.6:level=disabled" -ac 1 -ar 44100 -b:a 64k -map_metadata -1 sfx/applause.mp3
```

Ses dosyaları PWA ön belleğine alınmaz (yalnızca ses açıldığında indirilir).
