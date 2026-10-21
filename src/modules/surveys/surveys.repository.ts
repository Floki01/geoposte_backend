import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../infrastructure/prisma.js";
import type { CableType, PoleType } from "./surveys.validation.js";

export interface NewSurvey {
  id: string;
  name: string;
  notes: string | null;
  poles: {
    id: string;
    code: string | null;
    type: PoleType;
    latitude: number;
    longitude: number;
  }[];
  connections: {
    fromPoleId: string;
    toPoleId: string;
    cableType: CableType;
  }[];
  photos: {
    poleId: string;
    storageKey: string;
    fileName: string;
  }[];
}

export interface SurveyTotals {
  poles: number;
  connections: number;
  photos: number;
}

export interface SurveySummary {
  id: string;
  name: string;
  notes: string | null;
  createdAt: Date;
  totals: SurveyTotals;
}

export interface SurveyGraph {
  id: string;
  name: string;
  notes: string | null;
  createdAt: Date;
  poles: {
    id: string;
    code: string | null;
    type: PoleType;
    latitude: number;
    longitude: number;
    createdAt: Date;
  }[];
  connections: {
    id: string;
    fromPoleId: string;
    toPoleId: string;
    cableType: CableType;
    createdAt: Date;
  }[];
  photos: {
    id: string;
    poleId: string;
    fileName: string;
    storageKey: string;
    createdAt: Date;
  }[];
}

export interface PoleUpdate {
  id: string;
  type?: PoleType;
  code?: string | null;
}

export interface ConnectionUpdate {
  id: string;
  cableType: CableType;
}

export interface SurveyUpdate {
  name?: string;
  notes?: string | null;
  poles: PoleUpdate[];
  connections: ConnectionUpdate[];
}

export type SurveyUpdateResult =
  | { status: "missing_survey" }
  | { status: "missing_items"; poles: number[]; connections: number[] }
  | { status: "updated" };

const TRANSACTION_TIMEOUT_MS = 30_000;

export async function updateSurveyRecords(surveyId: string, update: SurveyUpdate): Promise<SurveyUpdateResult> {
  return prisma.$transaction(
    async (tx) => {
      const survey = await tx.levantamiento.findUnique({ where: { id: surveyId }, select: { id: true } });
      if (!survey) {
        return { status: "missing_survey" };
      }

      const foundPoles =
        update.poles.length === 0
          ? []
          : await tx.poste.findMany({
              where: { levantamientoId: surveyId, id: { in: update.poles.map((pole) => pole.id) } },
              select: { id: true },
            });
      const foundPoleIds = new Set(foundPoles.map((pole) => pole.id));
      const missingPoles = update.poles.flatMap((pole, index) => (foundPoleIds.has(pole.id) ? [] : [index]));

      const foundConnections =
        update.connections.length === 0
          ? []
          : await tx.conexion.findMany({
              where: { levantamientoId: surveyId, id: { in: update.connections.map((connection) => connection.id) } },
              select: { id: true },
            });
      const foundConnectionIds = new Set(foundConnections.map((connection) => connection.id));
      const missingConnections = update.connections.flatMap((connection, index) =>
        foundConnectionIds.has(connection.id) ? [] : [index],
      );

      if (missingPoles.length > 0 || missingConnections.length > 0) {
        return { status: "missing_items", poles: missingPoles, connections: missingConnections };
      }

      if (update.name !== undefined || update.notes !== undefined) {
        await tx.levantamiento.update({
          where: { id: surveyId },
          data: {
            ...(update.name !== undefined ? { nombre: update.name } : {}),
            ...(update.notes !== undefined ? { observaciones: update.notes } : {}),
          },
        });
      }

      for (const pole of update.poles) {
        await tx.poste.update({
          where: { id: pole.id },
          data: {
            ...(pole.type !== undefined ? { tipo: pole.type } : {}),
            ...(pole.code !== undefined ? { codigo: pole.code } : {}),
          },
        });
      }

      for (const connection of update.connections) {
        await tx.conexion.update({
          where: { id: connection.id },
          data: { tipo: connection.cableType },
        });
      }

      return { status: "updated" };
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );
}

export async function insertSurvey(survey: NewSurvey): Promise<{ createdAt: Date }> {
  return prisma.$transaction(
    async (tx) => {
      const created = await tx.levantamiento.create({
        data: { id: survey.id, nombre: survey.name, observaciones: survey.notes },
        select: { creadoEn: true },
      });

      const poleRows = survey.poles.map(
        (pole) => Prisma.sql`(
          ${pole.id}::uuid,
          ${survey.id}::uuid,
          ${pole.code},
          ${pole.type}::"tipo_poste",
          ST_SetSRID(ST_MakePoint(${pole.longitude}::double precision, ${pole.latitude}::double precision), 4326)::geography
        )`,
      );

      await tx.$executeRaw`
        INSERT INTO "postes" ("id", "levantamiento_id", "codigo", "tipo", "ubicacion")
        VALUES ${Prisma.join(poleRows)}
      `;

      if (survey.connections.length > 0) {
        await tx.conexion.createMany({
          data: survey.connections.map((connection) => ({
            levantamientoId: survey.id,
            posteOrigenId: connection.fromPoleId,
            posteDestinoId: connection.toPoleId,
            tipo: connection.cableType,
          })),
        });
      }

      if (survey.photos.length > 0) {
        await tx.fotoPoste.createMany({
          data: survey.photos.map((photo) => ({
            posteId: photo.poleId,
            claveArchivo: photo.storageKey,
            nombreArchivo: photo.fileName,
          })),
        });
      }

      return { createdAt: created.creadoEn };
    },
    { timeout: TRANSACTION_TIMEOUT_MS },
  );
}

export async function findSurveys(skip: number, take: number): Promise<{ surveys: SurveySummary[]; total: number }> {
  const [rows, total] = await prisma.$transaction([
    prisma.$queryRaw<
      {
        id: string;
        name: string;
        notes: string | null;
        created_at: Date;
        poles: number;
        connections: number;
        photos: number;
      }[]
    >`
      SELECT
        l."id",
        l."nombre" AS "name",
        l."observaciones" AS "notes",
        l."creado_en" AS "created_at",
        (SELECT count(*) FROM "postes" p WHERE p."levantamiento_id" = l."id")::int AS "poles",
        (SELECT count(*) FROM "conexiones" c WHERE c."levantamiento_id" = l."id")::int AS "connections",
        (
          SELECT count(*)
          FROM "fotos_poste" f
          JOIN "postes" p ON p."id" = f."poste_id"
          WHERE p."levantamiento_id" = l."id"
        )::int AS "photos"
      FROM "levantamientos" l
      ORDER BY l."creado_en" DESC, l."id"
      LIMIT ${take} OFFSET ${skip}
    `,
    prisma.levantamiento.count(),
  ]);

  return {
    total,
    surveys: rows.map((row) => ({
      id: row.id,
      name: row.name,
      notes: row.notes,
      createdAt: row.created_at,
      totals: { poles: row.poles, connections: row.connections, photos: row.photos },
    })),
  };
}

/** Deletes the survey and its graph. Returns null when it does not exist, otherwise the storage keys of its photos. */
export async function deleteSurveyRecord(id: string): Promise<string[] | null> {
  return prisma.$transaction(async (tx) => {
    const survey = await tx.levantamiento.findUnique({ where: { id }, select: { id: true } });
    if (!survey) {
      return null;
    }

    const photos = await tx.fotoPoste.findMany({
      where: { poste: { levantamientoId: id } },
      select: { claveArchivo: true },
    });
    await tx.levantamiento.delete({ where: { id } });
    return photos.map((photo) => photo.claveArchivo);
  });
}

export async function findSurveyPhoto(
  surveyId: string,
  photoId: string,
): Promise<{ fileName: string; storageKey: string } | null> {
  const photo = await prisma.fotoPoste.findFirst({
    where: { id: photoId, poste: { levantamientoId: surveyId } },
    select: { nombreArchivo: true, claveArchivo: true },
  });

  return photo ? { fileName: photo.nombreArchivo, storageKey: photo.claveArchivo } : null;
}

export async function findSurveyGraph(id: string): Promise<SurveyGraph | null> {
  const [survey, poles, connections, photos] = await prisma.$transaction([
    prisma.levantamiento.findUnique({
      where: { id },
      select: { id: true, nombre: true, observaciones: true, creadoEn: true },
    }),
    prisma.$queryRaw<
      {
        id: string;
        code: string | null;
        type: PoleType;
        latitude: number;
        longitude: number;
        created_at: Date;
      }[]
    >`
      SELECT
        "id",
        "codigo" AS "code",
        "tipo"::text AS "type",
        ST_Y("ubicacion"::geometry) AS "latitude",
        ST_X("ubicacion"::geometry) AS "longitude",
        "creado_en" AS "created_at"
      FROM "postes"
      WHERE "levantamiento_id" = ${id}::uuid
      ORDER BY "creado_en", "id"
    `,
    prisma.conexion.findMany({
      where: { levantamientoId: id },
      orderBy: [{ creadoEn: "asc" }, { id: "asc" }],
    }),
    prisma.fotoPoste.findMany({
      where: { poste: { levantamientoId: id } },
      orderBy: [{ creadoEn: "asc" }, { id: "asc" }],
    }),
  ]);

  if (!survey) {
    return null;
  }

  return {
    id: survey.id,
    name: survey.nombre,
    notes: survey.observaciones,
    createdAt: survey.creadoEn,
    poles: poles.map((pole) => ({
      id: pole.id,
      code: pole.code,
      type: pole.type,
      latitude: pole.latitude,
      longitude: pole.longitude,
      createdAt: pole.created_at,
    })),
    connections: connections.map((connection) => ({
      id: connection.id,
      fromPoleId: connection.posteOrigenId,
      toPoleId: connection.posteDestinoId,
      cableType: connection.tipo,
      createdAt: connection.creadoEn,
    })),
    photos: photos.map((photo) => ({
      id: photo.id,
      poleId: photo.posteId,
      fileName: photo.nombreArchivo,
      storageKey: photo.claveArchivo,
      createdAt: photo.creadoEn,
    })),
  };
}
