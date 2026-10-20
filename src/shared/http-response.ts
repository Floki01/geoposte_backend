import type { Response } from "express";
import type { FieldErrors } from "./app-error.js";

export function sendSuccess(
  res: Response,
  statusCode: number,
  message: string,
  data: unknown,
  meta?: Record<string, unknown>,
): void {
  res.status(statusCode).json(meta ? { success: true, message, data, meta } : { success: true, message, data });
}

export function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  errors: FieldErrors | null = null,
): void {
  res.status(statusCode).json({ success: false, code, message, errors });
}
