import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { sendSuccess } from "../../shared/http-response.js";
import {
  createSurvey,
  deleteSurvey,
  exportSurveyGeoJson,
  getSurvey,
  getSurveyPhoto,
  listSurveys,
  updateSurvey,
  type UploadedPhoto,
} from "./surveys.service.js";
import {
  parseCreateSurveyInput,
  parseListSurveysQuery,
  parsePhotoId,
  parseSurveyId,
  parseUpdateSurveyInput,
} from "./surveys.validation.js";

export async function createSurveyHandler(req: Request, res: Response): Promise<void> {
  const input = parseCreateSurveyInput(req.body?.data);
  const files: UploadedPhoto[] = (Array.isArray(req.files) ? req.files : []).map((file) => ({
    fieldName: file.fieldname,
    originalName: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    path: file.path,
  }));

  const survey = await createSurvey(input, files);
  sendSuccess(res, 201, "Levantamiento guardado correctamente", survey);
}

export async function listSurveysHandler(req: Request, res: Response): Promise<void> {
  const { surveys, total, page, pageSize } = await listSurveys(parseListSurveysQuery(req.query));
  sendSuccess(res, 200, "Levantamientos obtenidos correctamente", surveys, { total, page, pageSize });
}

export async function getSurveyHandler(req: Request, res: Response): Promise<void> {
  const survey = await getSurvey(parseSurveyId(req.params.id));
  sendSuccess(res, 200, "Levantamiento obtenido correctamente", survey);
}

export async function updateSurveyHandler(req: Request, res: Response): Promise<void> {
  const survey = await updateSurvey(parseSurveyId(req.params.id), parseUpdateSurveyInput(req.body));
  sendSuccess(res, 200, "Levantamiento actualizado correctamente", survey);
}

export async function deleteSurveyHandler(req: Request, res: Response): Promise<void> {
  await deleteSurvey(parseSurveyId(req.params.id));
  res.status(204).send();
}

export async function downloadSurveyGeoJsonHandler(req: Request, res: Response): Promise<void> {
  const file = await exportSurveyGeoJson(parseSurveyId(req.params.id));

  res.status(200);
  res.setHeader("Content-Type", "application/geo+json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(file.content);
}

export async function getSurveyPhotoHandler(req: Request, res: Response): Promise<void> {
  const surveyId = parseSurveyId(req.params.id);
  const photoId = parsePhotoId(req.params.photoId);
  const photo = await getSurveyPhoto(surveyId, photoId);

  res.status(200);
  res.setHeader("Content-Type", photo.contentType);
  if (photo.contentLength !== undefined) {
    res.setHeader("Content-Length", photo.contentLength);
  }
  // Las fotos nunca se reemplazan: cada una tiene un id y una clave de almacenamiento propios.
  res.setHeader("Cache-Control", "private, max-age=86400, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(photo.fileName)}`);

  try {
    await pipeline(photo.body, res);
  } catch (error) {
    if (res.destroyed && (error as NodeJS.ErrnoException).code === "ERR_STREAM_PREMATURE_CLOSE") {
      return;
    }
    throw error;
  }
}
