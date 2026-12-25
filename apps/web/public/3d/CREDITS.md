# 3D gol tekrarı dosyaları: kaynaklar ve lisanslar

Hepsi **CC0 1.0** (kamu malı): repoda tutulabilir, isim vermek zorunlu değil; teşekkür için yazıldı.

| Dosya         | Kaynak                                                                                                                                                                                                                                                                                                                              | Lisans |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `player.glb`  | Quaternius: [Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) (`Superhero_Male_FullBody`, `Hair_Buzzed`, `Hair_SimpleParted`), [Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) ve [2](https://quaternius.com/packs/universalanimationlibrary2.html) | CC0    |
| `face.glb`    | [MakeHuman verileri](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data) · Data Collection AB, Joel Palmius, Jonas Hauquier ve Manuel Bastioni                                                                                                                            | CC0    |
| `skin.webp`   | MakeHuman sistem tenleri (`skins/*_male`, 7 doku; görsellerin üstünde kamu malı damgası) · npm [`makehuman-data@0.0.2`](https://www.npmjs.com/package/makehuman-data) aynasından; Blender'da pişirildi                                                                                                                              | CC0    |
| `stadium.jpg` | Poly Haven: [Stadium 01](https://polyhaven.com/a/stadium_01), Sergej Majboroda (ton eşlenmiş JPG, 4096×2048'e küçültüldü)                                                                                                                                                                                                           | CC0    |
| `grass.webp`  | ambientCG: [Grass005](https://ambientcg.com/view?id=Grass005) (renk dokusu, 512×512'ye küçültüldü)                                                                                                                                                                                                                                  | CC0    |

`player.glb` `apps/web/scripts/build-3d.mjs` ile üretilir (gövde forma bölgelerine ayrılır, dokular atılır, seçilen animasyonlar taşınır, meshopt ile sıkıştırılır). Kaynak paketler repoda değil; nasıl yeniden üretileceği scriptin başında ve [`docs/3D_ASSETS.md`](../../../../docs/3D_ASSETS.md)'de.

## Yüz modelini yeniden üretme

MakeHuman'ın `a8bc2d54ff0ac92e78ff71431b1023eda42bf482` sürümündeki `makehuman/data` klasörünü kullanın. Proje kökünden çalıştırın.

```sh
node apps/web/scripts/build-match-face.mjs /path/to/makehuman/makehuman/data
```

Betik `3dobjs/base.obj`, `targets/expression/units/caucasian/` altındaki ifadeler ve `scripts/face-types.mjs`'in adını verdiği kalıcı biçimleri (`targets/` altında `macrodetails`, `head`, `nose`, `eyes`, `chin`, `cheek`, `mouth`, `forehead`, `ears`, `asym`) okur; her dosyanın içindeki CC0 bildirimini kontrol eder, bulamazsa durur. Baş ve boyun bölgesini ayırır, gözler ve ağız içi için yüzeyler ekler, sekiz ifade için konum ve normal farklarını hesaplar. Sıkıştırılmış sonuç `apps/web/public/3d/face.glb` dosyasına yazılır.

## Ten atlasını yeniden üretme

`npm pack makehuman-data@0.0.2` paketinin `public/data/skins/*_male/textures/*.png` dosyalarını tek klasöre kopyalayın, yukarıdaki MakeHuman veri klasörüyle birlikte Blender 5'e verin; çıkan PNG'yi WebP'ye çevirin (kalite 88).

```sh
blender -b -P apps/web/scripts/bake-face-skin.py -- /path/to/makehuman/data /path/to/skins atlas.png
```

## Kramponlar ve hareketler

Krampon panelleri, renk paletleri, destek ayağı ve kaleci inişi bu oyun için kaynak kodunda üretildi. Harici marka görseli, animasyon klibi veya doku kullanılmadı. Bu kodlar projenin kaynak koduyla aynı kullanım koşullarına tabidir.
