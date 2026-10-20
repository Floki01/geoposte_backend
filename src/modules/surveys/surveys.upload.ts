import { rm } from "node:fs/promises";
import type { RequestHandler } from "express";
import multer from "multer";
import { AppError } from "../../shared/app-error.js";

const MAX_PHOTO_SIZE_MB = 10;
const MAX_PHOTOS_PER_REQUEST = 500;

const upload = multer({
  storage: multer.diskStorage({}),
  defParamCharset: "utf8",
  limits: {
    fileSize: MAX_PHOTO_SIZE_MB * 1024 * 1024,
    files: MAX_PHOTOS_PER_REQUEST,
    fields: 5,
    fieldSize: 5 * 1024 * 1024,
  },
}).any();

function toAppError(error: multer.MulterError): AppError {
  switch (error.code) {
    case "LIMIT_FILE_SIZE":
      return new AppError(413, "FILE_TOO_LARGE", `Cada foto puede pesar como máximo ${MAX_PHOTO_SIZE_MB} MB`);
    case "LIMIT_FILE_COUNT":
      return new AppError(413, "TOO_MANY_FILES", `Se pueden enviar como máximo ${MAX_PHOTOS_PER_REQUEST} fotos por levantamiento`);
    case "LIMIT_FIELD_VALUE":
      return new AppError(413, "PAYLOAD_TOO_LARGE", "El campo data es demasiado grande");
    default:
      return new AppError(400, "INVALID_MULTIPART", "El formulario multipart no es válido");
  }
}

function removeTemporaryFiles(files: unknown): void {
  if (!Array.isArray(files)) {
    return;
  }

  for (const file of files as Express.Multer.File[]) {
    rm(file.path, { force: true }).catch((error: unknown) => {
      console.error("No se pudo borrar un archivo temporal", error);
    });
  }
}

export const receiveSurveyUpload: RequestHandler = (req, res, next) => {
  if (!req.is("multipart/form-data")) {
    next(new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "La petición debe enviarse como multipart/form-data"));
    return;
  }

  upload(req, res, (error?: unknown) => {
    res.on("close", () => removeTemporaryFiles(req.files));

    if (error instanceof multer.MulterError) {
      next(toAppError(error));
      return;
    }

    next(error);
  });
};
