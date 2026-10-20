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

const TRANSACTION_TIMEOUT_MS = 30_000;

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
