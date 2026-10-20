export type FieldErrors = Record<string, string>;

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly errors: FieldErrors | null = null,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function validationError(errors: FieldErrors): AppError {
  return new AppError(400, "VALIDATION_ERROR", "Los datos enviados no son válidos", errors);
}
