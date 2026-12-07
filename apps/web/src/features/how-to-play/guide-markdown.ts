/**
 * Kullanım kılavuzu için küçük Markdown çözümleyici (dış bağımlılık yok). Yalnızca kılavuzun
 * kullandığı biçimler: başlıklar, paragraf, alıntı, yatay çizgi, madde ve numaralı listeler
 * (girintiyle iç içe), tablolar; satır içinde **kalın**, _eğik_ ve `kod`.
 */

export type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "paragraph"; text: string }
  | { kind: "quote"; lines: string[] }
  | { kind: "rule" }
  | { kind: "list"; ordered: boolean; items: ListItem[] }
  | { kind: "table"; head: string[]; rows: string[][] };

export interface ListItem {
  text: string;
  children: Block[];
}

/** Kılavuzun bir `##` bölümü: başlığı, sayfa içi bağlantısı ve blokları. */
export interface GuideSection {
  id: string;
  title: string;
  blocks: Block[];
}

const LIST_ITEM = /^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$/;
const indentOf = (line: string) => line.length - line.trimStart().length;
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** Satırları bloklara çevirir; liste maddesinin altındaki daha girintili satırlar o maddeye aittir. */
function parseLines(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (trimmed === "") {
      i++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading) {
      blocks.push({ kind: "heading", level: heading[1]!.length, text: heading[2]! });
      i++;
      continue;
    }
    if (/^-{3,}$/.test(trimmed)) {
      blocks.push({ kind: "rule" });
      i++;
      continue;
    }
    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quote.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push({ kind: "quote", lines: quote.filter((l) => l !== "") });
      continue;
    }
    if (trimmed.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const row = lines[i]!.trim();
        if (!/^\|[\s|:-]+\|$/.test(row)) rows.push(cells(row));
        i++;
      }
      const [head = [], ...body] = rows;
      blocks.push({ kind: "table", head, rows: body });
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      const base = indentOf(line);
      const ordered = item[2] !== undefined;
      const items: ListItem[] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        const m = LIST_ITEM.exec(current);
        if (!m || indentOf(current) !== base) break;
        i++;
        // Bu maddenin altındaki daha girintili satırlar (alt liste, tablo) çocuklarıdır.
        const child: string[] = [];
        while (i < lines.length) {
          const next = lines[i]!;
          if (next.trim() === "") {
            const after = lines.slice(i + 1).find((l) => l.trim() !== "");
            if (after === undefined || indentOf(after) <= base) break;
            child.push("");
            i++;
            continue;
          }
          if (indentOf(next) <= base) break;
          child.push(next);
          i++;
        }
        const strip = Math.min(...child.filter((l) => l.trim()).map(indentOf));
        items.push({
          text: m[3]!,
          children: parseLines(child.map((l) => l.slice(Number.isFinite(strip) ? strip : 0))),
        });
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }
    // Paragraf: boş satıra ya da başka bir blok başlangıcına kadar.
    const para: string[] = [];
    while (i < lines.length) {
      const l = lines[i]!.trim();
      if (l === "" || /^(#{1,6}\s|>|\||-{3,}$)/.test(l) || LIST_ITEM.test(lines[i]!)) break;
      para.push(l);
      i++;
    }
    blocks.push({ kind: "paragraph", text: para.join(" ") });
  }
  return blocks;
}

export function parseMarkdown(md: string): Block[] {
  return parseLines(md.replace(/\r\n?/g, "\n").split("\n"));
}

/** Türkçe harfleri sadeleştirip sayfa içi bağlantı kimliği üretir. */
export function slugify(text: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };
  return text
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (c) => map[c] ?? c)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Kılavuzu girişe (ilk `##`'den önceki her şey) ve `##` bölümlerine ayırır. */
export function splitSections(blocks: Block[]): { intro: Block[]; sections: GuideSection[] } {
  const intro: Block[] = [];
  const sections: GuideSection[] = [];
  for (const block of blocks) {
    if (block.kind === "heading" && block.level === 2) {
      sections.push({ id: slugify(block.text), title: block.text, blocks: [] });
    } else if (sections.length) {
      sections.at(-1)!.blocks.push(block);
    } else if (!(block.kind === "heading" && block.level === 1)) {
      intro.push(block);
    }
  }
  return { intro, sections };
}

/** Bir bloğun düz metni (arama için). */
export function blockText(block: Block): string {
  switch (block.kind) {
    case "heading":
    case "paragraph":
      return block.text;
    case "quote":
      return block.lines.join(" ");
    case "rule":
      return "";
    case "list":
      return block.items.map((i) => `${i.text} ${i.children.map(blockText).join(" ")}`).join(" ");
    case "table":
      return [block.head, ...block.rows].map((r) => r.join(" ")).join(" ");
  }
}

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "code"; text: string };

/** Satır içi biçim: **kalın**, _eğik_, `kod`. */
export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`|(?<![\p{L}\p{N}])_(.+?)_(?![\p{L}\p{N}])/gu;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ kind: "bold", text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: "code", text: m[2] });
    else out.push({ kind: "italic", text: m[3]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}
