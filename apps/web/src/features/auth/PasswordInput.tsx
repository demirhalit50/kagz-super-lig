import { Eye, EyeOff } from "lucide-react";
import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";

/** Göster/gizle düğmeli şifre alanı. Görünürlük dışarıdan yönetilir (iki alan birlikte açılsın). */
export function PasswordInput({
  visible,
  onToggle,
  ...props
}: Omit<ComponentProps<typeof Input>, "type"> & { visible: boolean; onToggle?: () => void }) {
  return (
    <div className="relative">
      <Input {...props} type={visible ? "text" : "password"} className="pr-12" />
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={visible ? "Şifreyi gizle" : "Şifreyi göster"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted"
        >
          {visible ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      )}
    </div>
  );
}
