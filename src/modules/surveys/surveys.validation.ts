import { z } from "zod";
import { validationError, type FieldErrors } from "../../shared/app-error.js";

export const POLE_TYPES = [
  "POSTE_8_7",
  "POSTE_10",
  "POSTE_11_5",
  "POSTE_13_5",
  "POSTE_15",
  "POSTE_17_5",
] as const;

export const CABLE_TYPES = [
  "ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_BT_N",
  "ALAMBRE_CU_DURO_DES_6_AWG_2_FAS_BT_N",
  "ALAMBRE_CU_DURO_DES_6_AWG_3_FAS_BT_N",
  "CABLE_ALU_AIS_XLPE_PREENS_1X25_25_1_FAS_BT_N",
  "CABLE_ALU_AIS_XLPE_PREENS_1X25_25_2_FAS_BT_N",
  "CABLE_ALU_AIS_XLPE_BT_3X50_50_MM2_3_FAS_BT_N",
  "ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_MT",
  "ALAMBRE_CU_DURO_DES_6_AWG_2_FAS_MT",
  "ALAMBRE_CU_DURO_DES_6_AWG_3_FAS_MT",
  "CABLE_ALU_AIS_XLPE_AAAC_4_AWG_1_FAS_MT",
  "CABLE_ALU_AIS_XLPE_AAAC_4_AWG_2_FAS_MT",
  "CABLE_ALU_AIS_XLPE_AAAC_4_AWG_3_FAS_MT",
  "CONDUCTOR_BICAPA_AAAC_35_MM2_1_FAS_MT",
  "CONDUCTOR_BICAPA_AAAC_35_MM2_2_FAS_MT",
  "CONDUCTOR_BICAPA_AAAC_35_MM2_3_FAS_MT",
] as const;

export type PoleType = (typeof POLE_TYPES)[number];
export type CableType = (typeof CABLE_TYPES)[number];

export const MAX_PHOTOS_PER_POLE = 20;

const reference = z.string().trim().min(1).max(100);

const poleSchema = z.object({
  ref: reference,
  code: z.string().trim().min(1).max(100).optional(),
  type: z.enum(POLE_TYPES).default("POSTE_8_7"),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  photos: z.array(reference).max(MAX_PHOTOS_PER_POLE).default([]),
});

const connectionSchema = z.object({
  fromRef: reference,
  toRef: reference,
  cableType: z.enum(CABLE_TYPES),
});

const createSurveySchema = z.object({
  name: z.string().trim().min(1).max(150),
  notes: z.string().trim().max(5000).optional(),
  poles: z.array(poleSchema).min(1).max(5000),
  connections: z.array(connectionSchema).max(10000).default([]),
});

export type CreateSurveyInput = z.infer<typeof createSurveySchema>;

const spanishErrors = z.locales.es().localeError;

export function parseCreateSurveyInput(rawData: unknown): CreateSurveyInput {
  if (typeof rawData !== "string") {
    throw validationError({ data: "El campo data es obligatorio y debe contener el levantamiento en JSON" });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawData);
  } catch {
    throw validationError({ data: "El campo data no contiene un JSON válido" });
  }

  const result = createSurveySchema.safeParse(json, { error: spanishErrors });

  if (!result.success) {
    throw validationError(toFieldErrors(result.error, "data"));
  }

  return result.data;
}

const listSurveysQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListSurveysQuery = z.infer<typeof listSurveysQuerySchema>;

export function parseListSurveysQuery(query: unknown): ListSurveysQuery {
  const result = listSurveysQuerySchema.safeParse(query, { error: spanishErrors });

  if (!result.success) {
    throw validationError(toFieldErrors(result.error, "query"));
  }

  return result.data;
}

const updatePoleSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(POLE_TYPES).optional(),
    code: z.string().trim().min(1).max(100).nullable().optional(),
  })
  .refine((pole) => pole.type !== undefined || pole.code !== undefined, {
    message: "Indicá el tipo o el código del poste",
    path: ["type"],
  });

const updateConnectionSchema = z.object({
  id: z.uuid(),
  cableType: z.enum(CABLE_TYPES),
});

const updateSurveySchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    notes: z
      .string()
      .trim()
      .max(5000)
      .nullable()
      .optional()
      .transform((value) => (value === "" ? null : value)),
    poles: z.array(updatePoleSchema).max(5000).optional(),
    connections: z.array(updateConnectionSchema).max(10000).optional(),
  })
  .refine(
    (body) =>
      body.name !== undefined ||
      body.notes !== undefined ||
      (body.poles?.length ?? 0) > 0 ||
      (body.connections?.length ?? 0) > 0,
    { message: "Enviá al menos un cambio" },
  );

export type UpdateSurveyInput = z.infer<typeof updateSurveySchema>;

export function parseUpdateSurveyInput(body: unknown): UpdateSurveyInput {
  const result = updateSurveySchema.safeParse(body, { error: spanishErrors });

  if (!result.success) {
    throw validationError(toFieldErrors(result.error, "body"));
  }

  const errors: FieldErrors = {};
  const seenPoles = new Set<string>();
  result.data.poles?.forEach((pole, index) => {
    if (seenPoles.has(pole.id)) {
      errors[`poles.${index}.id`] = "El id del poste está repetido";
    }
    seenPoles.add(pole.id);
  });

  const seenConnections = new Set<string>();
  result.data.connections?.forEach((connection, index) => {
    if (seenConnections.has(connection.id)) {
      errors[`connections.${index}.id`] = "El id del tramo está repetido";
    }
    seenConnections.add(connection.id);
  });

  if (Object.keys(errors).length > 0) {
    throw validationError(errors);
  }

  return result.data;
}

export function parseSurveyId(id: unknown): string {
  const result = z.uuid().safeParse(id);

  if (!result.success) {
    throw validationError({ id: "El id del levantamiento debe ser un UUID válido" });
  }

  return result.data;
}

export function parsePhotoId(id: unknown): string {
  const result = z.uuid().safeParse(id);

  if (!result.success) {
    throw validationError({ photoId: "El id de la foto debe ser un UUID válido" });
  }

  return result.data;
}

function toFieldErrors(error: z.ZodError, rootField: string): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const field = issue.path.length > 0 ? issue.path.join(".") : rootField;
    errors[field] ??= issue.message;
  }
  return errors;
}
