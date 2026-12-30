import type { GoalOfWeekWinner } from "@kagz/shared";

export function seasonPicks(winners: readonly GoalOfWeekWinner[]) {
  const seen = new Set<string>();
  return [...winners]
    .sort(
      (a, b) =>
        b.candidate.difficulty - a.candidate.difficulty ||
        (b.candidate.votes ?? 0) - (a.candidate.votes ?? 0) ||
        a.week - b.week,
    )
    .filter((w) => {
      const key = w.candidate.fixtureId + ":" + w.candidate.t;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5)
    .reverse();
}

// Sadece WebGL görüntüsü. Ses, gol müziği ve uygulama dışı ekranlar kayda girmez.
export function seasonRecorder(
  done: (url: string, extension: string) => void,
  fail: () => void,
  weekly = false,
) {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const c = canvas.getContext("2d");
  if (!c || !canvas.captureStream || typeof MediaRecorder === "undefined") return;
  const mime = [
    "video/mp4;codecs=avc1.42E01F",
    "video/mp4",
    "video/webm;codecs=vp8",
    "video/webm",
  ].find((v) => MediaRecorder.isTypeSupported(v));
  if (!mime) return;
  const stream = canvas.captureStream(30);
  const release = () => stream.getTracks().forEach((t) => t.stop());
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5000000 });
  } catch {
    release();
    return;
  }
  const pieces: Blob[] = [];
  let cancelled = false;
  let nextFrame = 0;
  recorder.ondataavailable = (e) => {
    if (e.data.size) pieces.push(e.data);
  };
  recorder.onerror = () => {
    cancelled = true;
    release();
    fail();
  };
  recorder.onstop = () => {
    release();
    if (cancelled) return;
    if (pieces.length) {
      const format = recorder.mimeType || mime;
      done(
        URL.createObjectURL(new Blob(pieces, { type: format })),
        format.startsWith("video/mp4") ? "mp4" : "webm",
      );
    } else fail();
  };
  return {
    frame(source: HTMLCanvasElement, w: GoalOfWeekWinner, rank: number) {
      if (cancelled) return;
      // Akış 30 FPS. Aradaki ekran karelerinde WebGL tamponunu kopyalama.
      const now = performance.now();
      if (now + 1 < nextFrame) return;
      nextFrame = Math.max(nextFrame, now - 4) + 1000 / 30;
      if (recorder.state === "inactive") recorder.start(1000);
      if (recorder.state === "paused") recorder.resume();
      const k = Math.min(1280 / source.width, 720 / source.height);
      const width = source.width * k,
        height = source.height * k;
      c.fillStyle = "#041123";
      c.fillRect(0, 0, 1280, 720);
      c.drawImage(source, (1280 - width) / 2, (720 - height) / 2, width, height);
      c.fillStyle = "#061630ee";
      c.fillRect(36, 594, 720, 88);
      c.fillStyle = "#56efcb";
      c.fillRect(36, 594, 85, 88);
      c.fillStyle = "#041427";
      c.font = "bold 38px Arial";
      c.fillText("#" + rank, 46, 652, 66);
      c.fillStyle = "#6af0cf";
      c.font = "bold 19px Arial";
      c.fillText(
        (weekly
          ? "KAGZ    /    HAFTANIN GOLLERİ      •      "
          : "KAGZ    /    SEZONUN GOLLERİ      •      ") +
          w.week +
          ". HAFTA",
        142,
        625,
      );
      c.fillStyle = "white";
      c.font = "bold 29px Arial";
      const g = w.candidate;
      c.fillText(
        g.playerName + "    " + g.minute + (g.added ? "+" + g.added : "") + "′",
        142,
        662,
        586,
      );
    },
    pause() {
      nextFrame = 0;
      if (recorder.state === "recording") recorder.pause();
    },
    stop(cancel = false) {
      cancelled = cancelled || cancel;
      if (recorder.state !== "inactive") recorder.stop();
      else {
        release();
        if (!cancelled) fail();
      }
    },
  };
}
