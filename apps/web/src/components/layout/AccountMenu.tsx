import { ChevronRight, CircleHelp, LogOut, UserRound, Volume2, VolumeX } from "lucide-react";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router";
import { Sheet } from "@/components/ui/sheet";
import { SoundSheet } from "@/features/audio/SoundButton";
import { useSoundPrefs } from "@/features/audio/hooks";
import { useLogout } from "@/hooks/queries";

/**
 * Telefon başlığındaki hesap düğmesi ve menüsü (arayüz incelemesi, madde 8): Hesabım, Ses,
 * Nasıl oynanır ve Çıkış tek pencerede. Başlıkta böylece etiketsiz altı simge yerine en çok dört
 * simge kalır (iddia, sesli oda, mesajlar, hesap). Masaüstünde yan menüde yer olduğu için kısayollar
 * orada ayrı durur.
 */
export function AccountMenu({ displayName }: { displayName?: string }) {
  const [open, setOpen] = useState<"menu" | "sound" | null>(null);
  const prefs = useSoundPrefs();
  const logout = useLogout();
  const navigate = useNavigate();
  const close = () => setOpen(null);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen("menu")}
        aria-label="Hesap menüsü"
        aria-haspopup="dialog"
        className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-foreground"
      >
        <UserRound className="size-5" />
      </button>
      {/* Başlığın bulanık arka planı sabit konumlu pencereyi kendine hapseder: body'ye çizilir. */}
      {open === "menu" &&
        createPortal(
          <Sheet title={displayName ?? "Hesap"} onClose={close}>
            <ul className="flex flex-col gap-1.5">
              <li>
                <Link to="/profile" onClick={close} className={ROW}>
                  <RowBody icon={<UserRound />} title="Hesabım" hint="Ad, şifre, e-posta" />
                </Link>
              </li>
              <li>
                <button type="button" onClick={() => setOpen("sound")} className={ROW}>
                  <RowBody
                    icon={prefs.enabled ? <Volume2 /> : <VolumeX />}
                    title="Ses"
                    hint={prefs.enabled ? "Açık" : "Kapalı"}
                  />
                </button>
              </li>
              <li>
                <Link to="/how-to-play" onClick={close} className={ROW}>
                  <RowBody icon={<CircleHelp />} title="Nasıl oynanır" hint="Kısa kılavuz" />
                </Link>
              </li>
              <li className="mt-2 border-t border-border pt-2">
                <button
                  type="button"
                  disabled={logout.isPending}
                  onClick={() =>
                    logout.mutate(undefined, {
                      onSettled: () => {
                        close();
                        navigate("/login");
                      },
                    })
                  }
                  className="flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-50 [&_svg]:size-5"
                >
                  <LogOut aria-hidden /> Çıkış yap
                </button>
              </li>
            </ul>
          </Sheet>,
          document.body,
        )}
      {open === "sound" &&
        createPortal(<SoundSheet prefs={prefs} onClose={close} />, document.body)}
    </>
  );
}

const ROW =
  "flex min-h-12 w-full items-center gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2 text-left hover:bg-surface-3";

function RowBody({ icon, title, hint }: { icon: ReactNode; title: string; hint: string }) {
  return (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center text-muted [&_svg]:size-5">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted">{hint}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </>
  );
}
