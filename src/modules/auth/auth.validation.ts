import { z } from "zod";
import { validationError, type FieldErrors } from "../../shared/app-error.js";

const spanishErrors = z.locales.es().localeError;

const loginSchema = z.object({
  email: z.email("El email no es válido").transform((value) => value.trim().toLowerCase()),
  password: z.string().min(1, "La contraseña es obligatoria").max(200),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, "El refresh token es obligatorio").max(500),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;

function toFieldErrors(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path.length > 0 ? issue.path.join(".") : "body";
    errors[field] ??= issue.message;
  }
  return errors;
}

export function parseLoginInput(body: unknown): LoginInput {
  const result = loginSchema.safeParse(body, { error: spanishErrors });
  if (!result.success) {
    throw validationError(toFieldErrors(result.error));
  }
  return result.data;
}

export function parseRefreshInput(body: unknown): RefreshInput {
  const result = refreshSchema.safeParse(body, { error: spanishErrors });
  if (!result.success) {
    throw validationError(toFieldErrors(result.error));
  }
  return result.data;
}
