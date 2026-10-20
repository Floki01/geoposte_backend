import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError } from "../shared/app-error.js";
import { sendError } from "../shared/http-response.js";

export const notFoundHandler: RequestHandler = (_req, _res, next) => {
  next(new AppError(404, "ROUTE_NOT_FOUND", "La ruta solicitada no existe"));
};

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof AppError) {
    sendError(res, error.statusCode, error.code, error.message, error.errors);
    return;
  }

  console.error(error);
  sendError(res, 500, "INTERNAL_SERVER_ERROR", "Ocurrió un error inesperado");
};
