# Ses dosyaları: kaynaklar ve lisanslar

Hepsi **CC0 1.0** (kamu malı): repoda tutulabilir, isim vermek zorunlu değil; teşekkür için yazıldı. Lisanslar 2026-12-09'da (kulüp parçaları 2026-12-11'de) OpenGameArt sayfalarından kontrol edildi.

| Dosya                        | Kaynak                                                                                                                                | Lisans |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `music/funked-up.mp3`        | Joth: [Funked Up](https://opengameart.org/content/funked-up)                                                                          | CC0    |
| `music/drive.mp3`            | Zane Little Music: [Drive](https://opengameart.org/content/drive-0)                                                                   | CC0    |
| `music/hella-bumps.mp3`      | The Cynic Project / pixelsphere.org: [Hella Bumps](https://opengameart.org/content/hella-bumps-menu-music)                            | CC0    |
| `music/action-track.mp3`     | LushoGames: [Action Track](https://opengameart.org/content/action-track)                                                              | CC0    |
| `music/match-opening.mp3`    | LushoGames, Action Track (yukarıdaki kaydın 6–27. saniyeleri, maç önü için 32 kHz)                                                    | CC0    |
| `sfx/applause.mp3`           | eXpl0it3r: [Applause in a large hall or church](https://opengameart.org/content/applause-in-a-large-hall-or-church)                   | CC0    |
| `club/anthem/hero.mp3`       | Zane Little Music: [It Takes a Hero](https://opengameart.org/content/it-takes-a-hero)                                                 | CC0    |
| `club/anthem/legend.mp3`     | CodeManu: [A Legend Will Rise (orchestral)](https://opengameart.org/content/a-legend-will-rise-orchestral)                            | CC0    |
| `club/anthem/gladiators.mp3` | Eldritch Grim: [Entry of the Gladiators (March of Triumph)](https://opengameart.org/content/entry-of-the-gladiators-march-of-triumph) | CC0    |
| `club/anthem/parade.mp3`     | CleytonKauffman: [Children's March Theme](https://opengameart.org/content/childrens-march-theme)                                      | CC0    |
| `club/anthem/triumph.mp3`    | Emma_MA: [Triumphant](https://opengameart.org/content/triumphant)                                                                     | CC0    |
| `club/anthem/thunder.mp3`    | The Oracle: [Thor: Bring Me Victory](https://opengameart.org/content/thor-bring-me-victory)                                           | CC0    |
| `club/anthem/knights.mp3`    | RandomMind: [Medieval Victory Theme](https://opengameart.org/content/medieval-victory-theme)                                          | CC0    |
| `club/goal/fever.mp3`        | MintoDog: [Fever Stadium](https://opengameart.org/content/fever-stadium)                                                              | CC0    |
| `club/goal/funky.mp3`        | Archonic: [Funky Victory Loop](https://opengameart.org/content/funky-victory-loop)                                                    | CC0    |
| `club/goal/summer.mp3`       | skrjablin: [Feel Good Summer Tune](https://opengameart.org/content/feel-good-summer-tune)                                             | CC0    |
| `club/goal/clap.mp3`         | OwlishMedia: [Happy Clappy Loop](https://opengameart.org/content/happy-clappy-loop)                                                   | CC0    |
| `club/goal/techno.mp3`       | madworldgames: [Magpie Techno Hype](https://opengameart.org/content/magpie-techno-hype-energetic-fun-charged)                         | CC0    |
| `club/goal/punk.mp3`         | madworldgames: [Punk Rock Metal Background Music](https://opengameart.org/content/punk-rock-metal-background-music)                   | CC0    |
| `club/goal/chiprock.mp3`     | bertsz: [Chiptuned Rock Tune](https://opengameart.org/content/ciptuned-rock-tune)                                                     | CC0    |
| `club/goal/brass.mp3`        | Emma_MA: [Jazz n Brass Loop](https://opengameart.org/content/jazz-n-brass-loop)                                                       | CC0    |
| `club/goal/arcade.mp3`       | Wolfgang_: [8-bit Victory Loop](https://opengameart.org/content/8-bit-victory-loop)                                                   | CC0    |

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

Kulüp marşları (`club/anthem`, ~30 sn) ve gol müzikleri (`club/goal`, ~15 sn) kaynağın bir diliminden kesildi; başı ve sonu yumuşak, aynı −16 LUFS eşitlemesiyle 96 kbps stereo MP3. Kısa döngüler (Funky) art arda eklenerek uzatıldı. Hangi dilimin alındığı (başlangıç saniyesi) kaynak dosyaya göre değişir:

```bash
ffmpeg -ss <başlangıç> -t <süre> -i <kaynak> -ac 2 -ar 44100 dilim.wav
ffmpeg -i dilim.wav -af "afade=t=in:d=<giriş>,afade=t=out:st=<süre−çıkış>:d=<çıkış>,loudnorm=I=-16:TP=-1.5:LRA=11:measured_…:linear=true" -ar 44100 -ac 2 -b:a 96k -map_metadata -1 club/<tür>/<ad>.mp3
```

Ses dosyaları PWA ön belleğine alınmaz (yalnızca ses açıldığında indirilir).
