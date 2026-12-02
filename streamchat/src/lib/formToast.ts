import type { FieldErrors } from "react-hook-form";
import { toast } from "sonner";

/**
 * Surfaces React Hook Form / Zod validation errors in a single clean error toast
 * (first error as the title, any additional errors listed in the description).
 */
export function showFormValidationToast(errors: FieldErrors): void {
  const messages: string[] = [];

  for (const fieldError of Object.values(errors)) {
    const msg = fieldError?.message;
    if (typeof msg === "string" && msg.trim() && !messages.includes(msg)) {
      messages.push(msg);
    }
  }

  if (messages.length === 0) return;

  const [first, ...rest] = messages;
  toast.error(first, {
    id: "form-validation-error",
    description: rest.length > 0 ? rest.join(" • ") : undefined,
  });
}
