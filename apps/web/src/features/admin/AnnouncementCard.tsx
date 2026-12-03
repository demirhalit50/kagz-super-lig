import { ANNOUNCEMENT_BODY_MAX, ANNOUNCEMENT_TITLE_MAX, type NewsItem } from "@kagz/shared";
import { Megaphone } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCreateAnnouncement } from "@/hooks/queries";
import { cn } from "@/lib/utils";
import { fieldClass } from "./ActionSheet";
import { adminErrorMessage } from "./admin-errors";

/**
 * Duyuru yaz (GAME_DESIGN › Duyurular): haber akışında herkese "Duyuru" olarak görünür. Sunucuya
 * giren her güncelleme yayından sonra buradan ilan edilir.
 */
export function AnnouncementCard() {
  const create = useCreateAnnouncement();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState<NewsItem | null>(null);
  const canSubmit = title.trim().length >= 3 && body.trim().length > 0;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit || create.isPending) return;
    create.mutate(
      { title: title.trim(), body: body.trim() },
      {
        onSuccess: (item) => {
          setSent(item);
          setTitle("");
          setBody("");
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Duyuru yaz</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-3 text-sm">
          <p className="text-muted">
            Duyuru haberlerde herkese "Lig yönetimi" imzasıyla görünür. Sunucuya güncelleme attıktan
            sonra neyin değiştiğini buradan ilan et.
          </p>
          <label className="flex flex-col gap-1">
            Başlık
            <input
              className={fieldClass}
              value={title}
              maxLength={ANNOUNCEMENT_TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ör. Güncelleme: grup davet bağlantısı geldi"
            />
          </label>
          <label className="flex flex-col gap-1">
            Metin
            <textarea
              className={cn(fieldClass, "min-h-32")}
              value={body}
              maxLength={ANNOUNCEMENT_BODY_MAX}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Neler değişti, kimi etkiliyor?"
            />
          </label>
          {create.error && (
            <p role="alert" className="text-danger">
              {adminErrorMessage(create.error)}
            </p>
          )}
          {sent && (
            <p role="status" className="text-success">
              "{sent.title}" yayımlandı.{" "}
              <Link to="/news" className="underline">
                Haberlerde gör
              </Link>
            </p>
          )}
          <Button type="submit" className="self-start" disabled={!canSubmit || create.isPending}>
            <Megaphone /> {create.isPending ? "Yayımlanıyor…" : "Duyuruyu yayımla"}
          </Button>
          <p className="text-xs text-muted">Duyuru işlem kaydına düşer ve silinemez.</p>
        </form>
      </CardContent>
    </Card>
  );
}
