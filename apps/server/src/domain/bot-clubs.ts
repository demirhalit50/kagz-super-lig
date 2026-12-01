/**
 * Sezon başında eksik yerleri dolduran bot takımların ad havuzu (GAME_DESIGN › Lig ve sezon
 * yapısı: kullanıcı sayısı az kalırsa boş yerleri bot takımlar doldurur). Sırayla, kullanılmamış
 * ilk ad alınır; admin sonradan kulübü yeniden adlandırabilir.
 */
export interface BotClubIdentity {
  name: string;
  shortName: string;
  primaryColor: string;
  secondaryColor: string;
}

const POOL: BotClubIdentity[] = [
  { name: "Anadolu Yıldızı", shortName: "ANA", primaryColor: "#D35400", secondaryColor: "#FDF2E9" },
  { name: "Marmara Dalgası", shortName: "MAR", primaryColor: "#2980B9", secondaryColor: "#EBF5FB" },
  { name: "Çukurova Gücü", shortName: "CUK", primaryColor: "#27AE60", secondaryColor: "#FFFFFF" },
  {
    name: "Palandöken Kartalları",
    shortName: "PAL",
    primaryColor: "#34495E",
    secondaryColor: "#ECF0F1",
  },
  { name: "Nemrut Devleri", shortName: "NEM", primaryColor: "#A04000", secondaryColor: "#F9E79F" },
  {
    name: "Sakarya Timsahları",
    shortName: "SAK",
    primaryColor: "#1E8449",
    secondaryColor: "#1B1B1B",
  },
  { name: "Kaçkar Boğaları", shortName: "KAC", primaryColor: "#6C3483", secondaryColor: "#FFFFFF" },
  {
    name: "Pamukkale Beyazları",
    shortName: "PAM",
    primaryColor: "#F8F9F9",
    secondaryColor: "#C0392B",
  },
  { name: "Ağrı Zirvesi", shortName: "AGR", primaryColor: "#5DADE2", secondaryColor: "#1B2631" },
  { name: "Efes Aslanları", shortName: "EFE", primaryColor: "#B7950B", secondaryColor: "#1B1B1B" },
  { name: "Bozkır Atlıları", shortName: "BOZ", primaryColor: "#935116", secondaryColor: "#FAE5D3" },
  {
    name: "Munzur Şahinleri",
    shortName: "MUN",
    primaryColor: "#117A65",
    secondaryColor: "#E8F8F5",
  },
  {
    name: "Göller Yöresi SK",
    shortName: "GOL",
    primaryColor: "#1F618D",
    secondaryColor: "#FDFEFE",
  },
  {
    name: "Kızılırmak Gençlik",
    shortName: "KIZ",
    primaryColor: "#922B21",
    secondaryColor: "#FDEDEC",
  },
  { name: "Yayla Rüzgarı", shortName: "YAY", primaryColor: "#229954", secondaryColor: "#F4F6F7" },
  {
    name: "Körfez Yelkenlileri",
    shortName: "KOR",
    primaryColor: "#2E86C1",
    secondaryColor: "#F7DC6F",
  },
];

const key = (name: string) => name.toLocaleLowerCase("tr");

/** `count` adet kullanılmamış bot kimliği (havuz biterse "Bot Takım N"). */
export function pickBotIdentities(takenNames: readonly string[], count: number): BotClubIdentity[] {
  const taken = new Set(takenNames.map(key));
  const out: BotClubIdentity[] = [];
  for (const candidate of POOL) {
    if (out.length === count) break;
    if (taken.has(key(candidate.name))) continue;
    taken.add(key(candidate.name));
    out.push(candidate);
  }
  for (let n = 1; out.length < count; n++) {
    const name = `Bot Takım ${n}`;
    if (taken.has(key(name))) continue;
    taken.add(key(name));
    out.push({
      name,
      shortName: `B${String(n).padStart(2, "0")}`.slice(0, 4),
      primaryColor: "#7F8C8D",
      secondaryColor: "#FFFFFF",
    });
  }
  return out;
}

/**
 * Lige girecek takım sayısı: en az `minTeams`; tek sayıda kulüp varsa bir bot daha eklenir
 * (bay haftası olmasın, herkes her hafta oynasın).
 */
export function leagueSize(existingClubs: number, minTeams: number): number {
  const size = Math.max(existingClubs, minTeams);
  return size % 2 === 1 ? size + 1 : size;
}
