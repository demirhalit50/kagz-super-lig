import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/** shadcn/ui Input. En az 44 px yükseklik; mobilde yakınlaştırmayı önlemek için 16 px yazı. */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "flex min-h-11 w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground placeholder:text-muted disabled:opacity-50 aria-invalid:border-danger",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";
