#!/usr/bin/env node
// Claude Code SessionStart hook'u: GitHub ile senkronize olur ve özetini oturum bağlamına koyar.
// CLAUDE.md > "Senkronizasyon" bölümü A adımlarının otomatik kısmıdır.
// Yıkıcı hiçbir şey yapmaz: yalnızca fetch ve (temiz main'de) fast-forward pull.
// Her koşulda 0 ile çıkar; hata olursa bunu bağlama yazar ve oturumu engellemez.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

function run(cmd, args, timeout = 20000) {
  try {
    const out = execFileSync(cmd, args, {
      encoding: "utf8",
      timeout,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    return { ok: true, out: out.trim() };
  } catch (err) {
    const e = /** @type {{ stderr?: string, message: string }} */ (err);
    return { ok: false, out: (e.stderr || e.message || "").toString().trim() };
  }
}

function findGh() {
  if (run("gh", ["--version"], 5000).ok) return "gh";
  const win = "C:\\Program Files\\GitHub CLI\\gh.exe";
  if (process.platform === "win32" && existsSync(win)) return win;
  return null;
}

const lines = ["## Oturum başı senkronizasyon (scripts/session-sync.mjs)"];
const git = (...args) => run("git", args);

if (!git("rev-parse", "--is-inside-work-tree").ok) {
  lines.push("- Git deposu bulunamadı; senkronizasyon atlandı.");
} else {
  const fetch = git("fetch", "--prune", "origin");
  lines.push(fetch.ok ? "- `git fetch` tamam." : `- UYARI: \`git fetch\` başarısız: ${fetch.out}`);

  const branch = git("rev-parse", "--abbrev-ref", "HEAD").out;
  const dirty = git("status", "--porcelain").out;
  lines.push(
    `- Branch: \`${branch}\`${dirty ? " (commit'lenmemiş değişiklikler VAR)" : " (temiz)"}`,
  );

  if (branch === "main" && !dirty) {
    const pull = git("pull", "--ff-only");
    lines.push(
      pull.ok ? "- `main` güncellendi (ff-only)." : `- UYARI: pull başarısız: ${pull.out}`,
    );
  } else if (branch === "main") {
    lines.push("- `main` kirli olduğu için pull yapılmadı. `main` üzerinde çalışılmaz: branch aç.");
  } else {
    const behind = git("rev-list", "--count", `HEAD..origin/main`);
    if (behind.ok && behind.out !== "0") {
      lines.push(
        `- Bu branch \`origin/main\`'in ${behind.out} commit gerisinde: \`git rebase origin/main\` düşün.`,
      );
    }
  }

  const log = git("log", "--oneline", "-10", "origin/main");
  if (log.ok && log.out) lines.push("", "### origin/main son commit'ler", "```", log.out, "```");

  const shared = git(
    "log",
    "--oneline",
    "-5",
    "--since=14.days",
    "origin/main",
    "--",
    "packages/shared",
  );
  if (shared.ok && shared.out) {
    lines.push(
      "",
      "### Son 14 günde packages/shared değişiklikleri (dikkat!)",
      "```",
      shared.out,
      "```",
    );
  }

  const gh = findGh();
  if (gh) {
    const prs = run(gh, ["pr", "list", "--state", "open", "--limit", "15"], 15000);
    lines.push(
      "",
      "### Açık PR'lar",
      prs.ok ? "```\n" + (prs.out || "(yok)") + "\n```" : `gh hatası: ${prs.out}`,
    );
  } else {
    lines.push("", "- `gh` bulunamadı; açık PR'lar listelenemedi.");
  }
}

lines.push("", "Kural: CLAUDE.md > Senkronizasyon B adımlarını bir işe başlamadan önce uygula.");

process.stdout.write(
  JSON.stringify({
    hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: lines.join("\n") },
  }),
);
