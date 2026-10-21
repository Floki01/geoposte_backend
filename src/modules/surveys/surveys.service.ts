import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import { deleteFiles, readFile, storeFile } from "../../infrastructure/storage.js";
import { AppError, validationError, type FieldErrors } from "../../shared/app-error.js";
import {
  findSurveyGraph,
  findSurveyPhoto,
  deleteSurveyRecord,
  findSurveys,
  insertSurvey,
  updateSurveyRecords,
  type NewSurvey,
  type SurveyGraph,
  type SurveySummary,
  type SurveyTotals,
} from "./surveys.repository.js";
import type { CreateSurveyInput, ListSurveysQuery, UpdateSurveyInput } from "./surveys.validation.js";

export interface UploadedPhoto {
  fieldName: string;
  originalName: string;
  mimeType: string;
  size: number;
  path: string;
}

export interface CreatedSurvey {
  id: string;
  name: string;
  createdAt: Date;
  poles: { ref: string; id: string }[];
  totals: { poles: number; connections: number; photos: number };
}

export interface SurveyPage {
  surveys: SurveySummary[];
  total: number;
  page: number;
  pageSize: number;
}

type GraphPhoto = Omit<SurveyGraph["photos"][number], "poleId">;

export interface SurveyDetail {
  id: string;
  name: string;
  notes: string | null;
  createdAt: Date;
  totals: SurveyTotals;
  poles: (SurveyGraph["poles"][number] & { photos: GraphPhoto[] })[];
  connections: SurveyGraph["connections"];
}

export interface SurveyPhotoContent {
  fileName: string;
  contentType: string;
  contentLength: number | undefined;
  body: Readable;
}

export interface SurveyGeoJsonFile {
  fileName: string;
  content: string;
}

type Position = [longitude: number, latitude: number];

interface GeoJsonFeature {
  type: "Feature";
  id: string;
  geometry: { type: "Point"; coordinates: Position } | { type: "LineString"; coordinates: Position[] };
  properties: Record<string, unknown>;
}

interface PendingUpload {
  key: string;
  file: UploadedPhoto;
}

const EXTENSION_BY_MIME_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const UPLOAD_CONCURRENCY = 4;
const MAX_FILE_NAME_LENGTH = 255;

function buildSurvey(input: CreateSurveyInput, files: UploadedPhoto[]) {
  const errors: FieldErrors = {};

  const filesByField = new Map<string, UploadedPhoto>();
  for (const file of files) {
    const field = `files.${file.fieldName}`;
    if (filesByField.has(file.fieldName)) {
      errors[field] = "Se recibió más de un archivo con este nombre";
    } else if (!EXTENSION_BY_MIME_TYPE[file.mimeType]) {
      errors[field] = "Formato no soportado. Usa JPEG, PNG o WebP";
    }
    filesByField.set(file.fieldName, file);
  }

  const surveyId = randomUUID();
  const poleIdsByRef = new Map<string, string>();
  const assignedFields = new Set<string>();
  const survey: NewSurvey = {
    id: surveyId,
    name: input.name,
    notes: input.notes ?? null,
    poles: [],
    connections: [],
    photos: [],
  };
  const uploads: PendingUpload[] = [];

  input.poles.forEach((pole, poleIndex) => {
    if (poleIdsByRef.has(pole.ref)) {
      errors[`poles.${poleIndex}.ref`] = `La referencia "${pole.ref}" está repetida`;
      return;
    }

    const poleId = randomUUID();
    poleIdsByRef.set(pole.ref, poleId);
    survey.poles.push({
      id: poleId,
      code: pole.code ?? null,
      type: pole.type,
      latitude: pole.latitude,
      longitude: pole.longitude,
    });

    pole.photos.forEach((fieldName, photoIndex) => {
      const field = `poles.${poleIndex}.photos.${photoIndex}`;

      if (assignedFields.has(fieldName)) {
        errors[field] = `La foto "${fieldName}" ya está asignada`;
        return;
      }
      assignedFields.add(fieldName);

      const file = filesByField.get(fieldName);
      if (!file) {
        errors[field] = `No se recibió el archivo "${fieldName}"`;
        return;
      }

      const extension = EXTENSION_BY_MIME_TYPE[file.mimeType];
      if (!extension) {
        return;
      }

      const key = `levantamientos/${surveyId}/postes/${poleId}/${randomUUID()}.${extension}`;
      survey.photos.push({
        poleId,
        storageKey: key,
        fileName: file.originalName.slice(0, MAX_FILE_NAME_LENGTH),
      });
      uploads.push({ key, file });
    });
  });

  for (const fieldName of filesByField.keys()) {
    if (!assignedFields.has(fieldName)) {
      errors[`files.${fieldName}`] ??= "El archivo no está asignado a ningún poste";
    }
  }

  input.connections.forEach((connection, index) => {
    const fromPoleId = poleIdsByRef.get(connection.fromRef);
    const toPoleId = poleIdsByRef.get(connection.toRef);

    if (!fromPoleId) {
      errors[`connections.${index}.fromRef`] = `No existe un poste con la referencia "${connection.fromRef}"`;
    }
    if (!toPoleId) {
      errors[`connections.${index}.toRef`] = `No existe un poste con la referencia "${connection.toRef}"`;
    }
    if (!fromPoleId || !toPoleId) {
      return;
    }
    if (fromPoleId === toPoleId) {
      errors[`connections.${index}.toRef`] = "Un tramo no puede empezar y terminar en el mismo poste";
      return;
    }

    survey.connections.push({ fromPoleId, toPoleId, cableType: connection.cableType });
  });

  if (Object.keys(errors).length > 0) {
    throw validationError(errors);
  }

  return { survey, uploads, poleIdsByRef };
}

async function storeUploads(uploads: PendingUpload[], storedKeys: string[]): Promise<void> {
  for (let start = 0; start < uploads.length; start += UPLOAD_CONCURRENCY) {
    const batch = uploads.slice(start, start + UPLOAD_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(async ({ key, file }) => {
        await storeFile({ key, localPath: file.path, contentType: file.mimeType, size: file.size });
        storedKeys.push(key);
      }),
    );

    const failure = results.find((result) => result.status === "rejected");
    if (failure) {
      throw failure.reason;
    }
  }
}

export async function createSurvey(input: CreateSurveyInput, files: UploadedPhoto[]): Promise<CreatedSurvey> {
  const { survey, uploads, poleIdsByRef } = buildSurvey(input, files);
  const storedKeys: string[] = [];

  try {
    await storeUploads(uploads, storedKeys);
    const { createdAt } = await insertSurvey(survey);

    return {
      id: survey.id,
      name: survey.name,
      createdAt,
      poles: [...poleIdsByRef].map(([ref, id]) => ({ ref, id })),
      totals: {
        poles: survey.poles.length,
        connections: survey.connections.length,
        photos: survey.photos.length,
      },
    };
  } catch (error) {
    await deleteFiles(storedKeys).catch((cleanupError: unknown) => {
      console.error("No se pudieron borrar las fotos de un levantamiento que no se guardó", cleanupError);
    });
    throw error;
  }
}

export async function updateSurvey(id: string, input: UpdateSurveyInput): Promise<SurveyDetail> {
  const result = await updateSurveyRecords(id, {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    poles: input.poles ?? [],
    connections: input.connections ?? [],
  });

  if (result.status === "missing_survey") {
    throw new AppError(404, "SURVEY_NOT_FOUND", "No se encontró el levantamiento solicitado");
  }

  if (result.status === "missing_items") {
    const errors: FieldErrors = {};
    for (const index of result.poles) {
      errors[`poles.${index}.id`] = "No se encontró el poste en este levantamiento";
    }
    for (const index of result.connections) {
      errors[`connections.${index}.id`] = "No se encontró el tramo en este levantamiento";
    }
    throw new AppError(
      404,
      "SURVEY_ITEM_NOT_FOUND",
      "Algunos postes o tramos no pertenecen a este levantamiento",
      errors,
    );
  }

  return getSurvey(id);
}

export async function deleteSurvey(id: string): Promise<void> {
  const storageKeys = await deleteSurveyRecord(id);

  if (storageKeys === null) {
    throw new AppError(404, "SURVEY_NOT_FOUND", "No se encontró el levantamiento solicitado");
  }

  await deleteFiles(storageKeys).catch((error: unknown) => {
    console.error("No se pudieron borrar las fotos de un levantamiento eliminado", error);
  });
}

export async function listSurveys({ page, pageSize }: ListSurveysQuery): Promise<SurveyPage> {
  const { surveys, total } = await findSurveys((page - 1) * pageSize, pageSize);
  return { surveys, total, page, pageSize };
}

export async function getSurvey(id: string): Promise<SurveyDetail> {
  const graph = await findSurveyGraph(id);

  if (!graph) {
    throw new AppError(404, "SURVEY_NOT_FOUND", "No se encontró el levantamiento solicitado");
  }

  const photosByPole = new Map<string, GraphPhoto[]>();
  for (const { poleId, ...photo } of graph.photos) {
    const polePhotos = photosByPole.get(poleId) ?? [];
    polePhotos.push(photo);
    photosByPole.set(poleId, polePhotos);
  }

  return {
    id: graph.id,
    name: graph.name,
    notes: graph.notes,
    createdAt: graph.createdAt,
    totals: {
      poles: graph.poles.length,
      connections: graph.connections.length,
      photos: graph.photos.length,
    },
    poles: graph.poles.map((pole) => ({ ...pole, photos: photosByPole.get(pole.id) ?? [] })),
    connections: graph.connections,
  };
}

function geoJsonFileName(surveyName: string, surveyId: string): string {
  const slug = surveyName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 80)
    .replace(/^-+|-+$/g, "");

  return `${slug || "levantamiento"}-${surveyId.slice(0, 8)}.geojson`;
}

export async function exportSurveyGeoJson(id: string): Promise<SurveyGeoJsonFile> {
  const graph = await findSurveyGraph(id);

  if (!graph) {
    throw new AppError(404, "SURVEY_NOT_FOUND", "No se encontró el levantamiento solicitado");
  }

  const polesById = new Map(graph.poles.map((pole) => [pole.id, pole]));

  const photosByPole = new Map<string, { id: string; fileName: string; url: string }[]>();
  for (const photo of graph.photos) {
    const polePhotos = photosByPole.get(photo.poleId) ?? [];
    polePhotos.push({ id: photo.id, fileName: photo.fileName, url: `/surveys/${graph.id}/photos/${photo.id}` });
    photosByPole.set(photo.poleId, polePhotos);
  }

  const poleFeatures: GeoJsonFeature[] = graph.poles.map((pole) => {
    const photos = photosByPole.get(pole.id) ?? [];
    return {
      type: "Feature",
      id: pole.id,
      geometry: { type: "Point", coordinates: [pole.longitude, pole.latitude] },
      properties: {
        featureType: "pole",
        code: pole.code,
        type: pole.type,
        createdAt: pole.createdAt.toISOString(),
        photoCount: photos.length,
        photos,
      },
    };
  });

  const connectionFeatures: GeoJsonFeature[] = graph.connections.flatMap((connection) => {
    const from = polesById.get(connection.fromPoleId);
    const to = polesById.get(connection.toPoleId);
    if (!from || !to) {
      return [];
    }

    return [
      {
        type: "Feature",
        id: connection.id,
        geometry: {
          type: "LineString",
          coordinates: [
            [from.longitude, from.latitude],
            [to.longitude, to.latitude],
          ],
        },
        properties: {
          featureType: "connection",
          fromPoleId: from.id,
          toPoleId: to.id,
          fromPoleCode: from.code,
          toPoleCode: to.code,
          cableType: connection.cableType,
          createdAt: connection.createdAt.toISOString(),
        },
      },
    ];
  });

  const featureCollection = {
    type: "FeatureCollection",
    name: graph.name,
    survey: {
      id: graph.id,
      name: graph.name,
      notes: graph.notes,
      createdAt: graph.createdAt.toISOString(),
    },
    features: [...poleFeatures, ...connectionFeatures],
  };

  return {
    fileName: geoJsonFileName(graph.name, graph.id),
    content: JSON.stringify(featureCollection, null, 2),
  };
}

export async function getSurveyPhoto(surveyId: string, photoId: string): Promise<SurveyPhotoContent> {
  const photo = await findSurveyPhoto(surveyId, photoId);
  const file = photo ? await readFile(photo.storageKey) : null;

  if (!photo || !file) {
    throw new AppError(404, "PHOTO_NOT_FOUND", "No se encontró la foto solicitada");
  }

  return {
    fileName: photo.fileName,
    contentType: file.contentType ?? "application/octet-stream",
    contentLength: file.contentLength,
    body: file.body,
  };
}
