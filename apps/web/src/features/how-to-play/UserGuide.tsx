import { Download, Search } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import guideMarkdown from "@/content/kullanim-kilavuzu.md?raw";
import { Button } from "@/components/ui/button";
import {
  blockText,
  parseInline,
  parseMarkdown,
  splitSections,
  type Block,
  type GuideSection,
} from "./guide-markdown";

/** İndirilen dosyanın adı. */
export const GUIDE_FILE_NAME = "KAGZ-Super-Lig-Kullanim-Kilavuzu.md";

function InlineText({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((part, i) =>
        part.kind === "bold" ? (
          <strong key={i} className="font-semibold">
            {part.text}
          </strong>
        ) : part.kind === "italic" ? (
          <em key={i}>{part.text}</em>
        ) : part.kind === "code" ? (
          <code key={i} className="rounded bg-surface-2 px-1 text-[0.9em]">
            {part.text}
          </code>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "heading":
      return (
        <h3 className="mt-2 font-display text-base font-semibold">
          <InlineText text={block.text} />
        </h3>
      );
    case "paragraph":
      return (
        <p>
          <InlineText text={block.text} />
        </p>
      );
    case "quote":
      return (
        <div className="flex flex-col gap-2 rounded-md border-l-4 border-home bg-surface-2 p-3">
          {block.lines.map((l, i) => (
            <p key={i}>
              <InlineText text={l} />
            </p>
          ))}
        </div>
      );
    case "rule":
      return <hr className="border-border" />;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          className={
            block.ordered
              ? "flex list-decimal flex-col gap-1.5 pl-5"
              : "flex list-disc flex-col gap-1.5 pl-5"
          }
        >
          {block.items.map((item, i) => (
            <li key={i}>
              <InlineText text={item.text} />
              {item.children.length > 0 && (
                <div className="mt-1.5 flex flex-col gap-1.5">
                  {item.children.map((child, j) => (
                    <BlockView key={j} block={child} />
                  ))}
                </div>
              )}
            </li>
          ))}
        </Tag>
      );
    }
    case "table":
      return (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-2">
              <tr>
                {block.head.map((h, i) => (
                  <th key={i} className="px-2 py-1.5 font-semibold">
                    <InlineText text={h} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i} className="border-t border-border">
                  {row.map((c, j) => (
                    <td key={j} className="px-2 py-1.5 align-top">
                      <InlineText text={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed">
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} />
      ))}
    </div>
  );
}

/** Kılavuzu `.md` dosyası olarak indirir (yapay zekaya vermek için). */
function downloadGuide() {
  const blob = new Blob([guideMarkdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = GUIDE_FILE_NAME;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const normalize = (s: string) => s.toLocaleLowerCase("tr");

/**
 * Ayrıntılı kullanım kılavuzu (`content/kullanim-kilavuzu.md`). Bölümler açılır kapanır; arama
 * kutusu eşleşen bölümleri süzer ve açar. Dosya indirilip bir yapay zekaya verilebilir.
 */
export function UserGuide() {
  const { intro, sections } = useMemo(() => splitSections(parseMarkdown(guideMarkdown)), []);
  const texts = useMemo(
    () =>
      new Map(
        sections.map((s) => [s.id, normalize(`${s.title} ${s.blocks.map(blockText).join(" ")}`)]),
      ),
    [sections],
  );
  const [query, setQuery] = useState("");
  const q = normalize(query.trim());
  const shown: GuideSection[] = q ? sections.filter((s) => texts.get(s.id)!.includes(q)) : sections;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="guide-title">
      <h2 id="guide-title" className="font-display text-lg font-bold">
        Kullanım kılavuzu
      </h2>
      <Blocks blocks={intro} />
      <Button type="button" variant="outline" onClick={downloadGuide}>
        <Download /> Kılavuzu indir (yapay zekaya vermek için)
      </Button>
      <label className="relative block">
        <span className="sr-only">Kılavuzda ara</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kılavuzda ara (ör. sakatlık, takas)"
          className="min-h-11 w-full rounded-md border border-border bg-background pr-3 pl-9 text-base"
        />
      </label>
      {shown.length === 0 ? (
        <p className="text-sm text-muted">"{query.trim()}" için bir şey bulunamadı.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {shown.map((s) => (
            <details
              key={`${s.id}-${q ? "q" : ""}`}
              id={s.id}
              open={!!q}
              className="group rounded-lg border border-border bg-surface"
            >
              <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 font-display font-semibold">
                <InlineText text={s.title} />
              </summary>
              <div className="border-t border-border p-4">
                <Blocks blocks={s.blocks} />
              </div>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
