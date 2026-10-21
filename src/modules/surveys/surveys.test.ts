import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import type { Server } from "node:http";
import bcrypt from "bcryptjs";
import { app } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../infrastructure/prisma.js";
import { deleteFiles, fileExists } from "../../infrastructure/storage.js";

let server: Server;
let baseUrl: string;
let accessToken: string;
const createdSurveyIds: string[] = [];
const testUserEmail = `surveys-test-${randomUUID()}@example.com`;
const testUserPassword = "TestPassword123!";

before(async () => {
  await prisma.usuario.create({
    data: {
      email: testUserEmail,
      passwordHash: await bcrypt.hash(testUserPassword, 4),
      nombre: "Usuario de pruebas",
      rol: "ADMIN",
    },
  });

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const loginResponse = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testUserEmail, password: testUserPassword }),
  });
  const loginBody = (await loginResponse.json()) as Record<string, any>;
  assert.equal(loginResponse.status, 200);
  accessToken = loginBody.data.accessToken;
});

after(async () => {
  const photos = await prisma.fotoPoste.findMany({
    where: { poste: { levantamientoId: { in: createdSurveyIds } } },
    select: { claveArchivo: true },
  });
  await deleteFiles(photos.map((photo) => photo.claveArchivo));
  await prisma.levantamiento.deleteMany({ where: { id: { in: createdSurveyIds } } });
  await prisma.usuario.deleteMany({ where: { email: testUserEmail } });
  await prisma.$disconnect();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}`, ...extra };
}

function jpeg(name: string): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])], name, { type: "image/jpeg" });
}

function surveyForm(data: unknown, files: Record<string, File> = {}): FormData {
  const form = new FormData();
  form.append("data", JSON.stringify(data));
  for (const [field, file] of Object.entries(files)) {
    form.append(field, file);
  }
  return form;
}

async function postSurvey(body: FormData | string, headers: Record<string, string> = {}) {
  const response = await fetch(`${baseUrl}/surveys`, {
    method: "POST",
    body,
    headers: authHeaders(headers),
  });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}

async function authFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  return fetch(`${baseUrl}${path}`, { ...init, headers });
}

const validSurvey = {
  name: "Barrio Norte",
  notes: "Primer recorrido",
  poles: [
    { ref: "p1", code: "A-01", type: "POSTE_10", latitude: -34.9011, longitude: -56.1645, photos: ["foto-1", "foto-2"] },
    { ref: "p2", latitude: -34.9015, longitude: -56.165 },
    { ref: "p3", latitude: -34.902, longitude: -56.1655 },
  ],
  connections: [
    { fromRef: "p1", toRef: "p2", cableType: "ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_BT_N" },
    { fromRef: "p2", toRef: "p3", cableType: "CONDUCTOR_BICAPA_AAAC_35_MM2_3_FAS_MT" },
    { fromRef: "p1", toRef: "p3", cableType: "CONDUCTOR_BICAPA_AAAC_35_MM2_3_FAS_MT" },
  ],
};

describe("POST /surveys", () => {
  test("rechaza peticiones sin autenticación", async () => {
    const response = await fetch(`${baseUrl}/surveys`, {
      method: "POST",
      body: surveyForm(validSurvey),
    });

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      success: false,
      code: "UNAUTHORIZED",
      message: "Se requiere autenticación",
      errors: null,
    });
  });

  test("guarda el levantamiento con su grafo y sus fotos", async () => {
    const { status, body } = await postSurvey(
      surveyForm(validSurvey, { "foto-1": jpeg("IMG_0001.jpg"), "foto-2": jpeg("IMG_0002.jpg") }),
    );

    assert.equal(status, 201);
    assert.equal(body.success, true);
    assert.equal(body.message, "Levantamiento guardado correctamente");
    assert.equal(body.data.name, "Barrio Norte");
    assert.deepEqual(body.data.totals, { poles: 3, connections: 3, photos: 2 });
    assert.deepEqual(
      body.data.poles.map((pole: { ref: string }) => pole.ref),
      ["p1", "p2", "p3"],
    );
    createdSurveyIds.push(body.data.id);

    const p1Id = body.data.poles[0].id;
    const [location] = await prisma.$queryRaw<{ lat: number; lon: number; tipo: string }[]>`
      SELECT ST_Y("ubicacion"::geometry) AS lat, ST_X("ubicacion"::geometry) AS lon, "tipo"::text AS tipo
      FROM "postes" WHERE "id" = ${p1Id}::uuid
    `;
    assert.deepEqual(location, { lat: -34.9011, lon: -56.1645, tipo: "POSTE_10" });

    const connections = await prisma.conexion.count({ where: { levantamientoId: body.data.id } });
    assert.equal(connections, 3);

    const photos = await prisma.fotoPoste.findMany({ where: { posteId: p1Id }, orderBy: { nombreArchivo: "asc" } });
    assert.deepEqual(
      photos.map((photo) => photo.nombreArchivo),
      ["IMG_0001.jpg", "IMG_0002.jpg"],
    );
    for (const photo of photos) {
      assert.equal(await fileExists(photo.claveArchivo), true);
    }
  });

  test("devuelve errores por campo cuando los datos no cumplen el formato", async () => {
    const { status, body } = await postSurvey(
      surveyForm({ name: "", poles: [{ ref: "p1", latitude: 120, longitude: -56.1 }] }),
    );

    assert.equal(status, 400);
    assert.equal(body.success, false);
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.equal(body.message, "Los datos enviados no son válidos");
    assert.deepEqual(Object.keys(body.errors).sort(), ["name", "poles.0.latitude"]);
  });

  test("rechaza referencias rotas, tramos sobre el mismo poste y fotos sin asignar", async () => {
    const { status, body } = await postSurvey(
      surveyForm(
        {
          name: "Con errores",
          poles: [
            { ref: "p1", latitude: -34.9, longitude: -56.1, photos: ["foto-faltante"] },
            { ref: "p1", latitude: -34.9, longitude: -56.1 },
          ],
          connections: [
            { fromRef: "p1", toRef: "p9", cableType: "ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_MT" },
            { fromRef: "p1", toRef: "p1", cableType: "ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_MT" },
          ],
        },
        { "foto-suelta": jpeg("suelta.jpg") },
      ),
    );

    assert.equal(status, 400);
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.deepEqual(body.errors, {
      "files.foto-suelta": "El archivo no está asignado a ningún poste",
      "poles.0.photos.0": 'No se recibió el archivo "foto-faltante"',
      "poles.1.ref": 'La referencia "p1" está repetida',
      "connections.0.toRef": 'No existe un poste con la referencia "p9"',
      "connections.1.toRef": "Un tramo no puede empezar y terminar en el mismo poste",
    });
  });

  test("rechaza archivos que no son imágenes", async () => {
    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "plano.pdf", { type: "application/pdf" });
    const { status, body } = await postSurvey(
      surveyForm(
        { name: "Con PDF", poles: [{ ref: "p1", latitude: -34.9, longitude: -56.1, photos: ["foto-1"] }] },
        { "foto-1": pdf },
      ),
    );

    assert.equal(status, 400);
    assert.deepEqual(body.errors, { "files.foto-1": "Formato no soportado. Usa JPEG, PNG o WebP" });
  });

  test("exige el campo data con JSON válido", async () => {
    const form = new FormData();
    form.append("data", "{no es json");
    const { status, body } = await postSurvey(form);

    assert.equal(status, 400);
    assert.deepEqual(body.errors, { data: "El campo data no contiene un JSON válido" });
  });

  test("rechaza peticiones que no son multipart", async () => {
    const { status, body } = await postSurvey(JSON.stringify(validSurvey), { "Content-Type": "application/json" });

    assert.equal(status, 415);
    assert.deepEqual(body, {
      success: false,
      code: "UNSUPPORTED_MEDIA_TYPE",
      message: "La petición debe enviarse como multipart/form-data",
      errors: null,
    });
  });
});

describe("GET /surveys", () => {
  let survey: { id: string; poles: { ref: string; id: string }[] };

  before(async () => {
    const { status, body } = await postSurvey(
      surveyForm(validSurvey, { "foto-1": jpeg("IMG_0001.jpg"), "foto-2": jpeg("IMG_0002.jpg") }),
    );
    assert.equal(status, 201);
    survey = body.data;
    createdSurveyIds.push(survey.id);
  });

  function poleId(ref: string): string {
    const pole = survey.poles.find((candidate) => candidate.ref === ref);
    assert.ok(pole);
    return pole.id;
  }

  test("lista los levantamientos con sus totales y el total registrado", async () => {
    const response = await authFetch("/surveys?page=1&pageSize=5");
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.message, "Levantamientos obtenidos correctamente");
    assert.equal(body.meta.page, 1);
    assert.equal(body.meta.pageSize, 5);
    assert.ok(body.meta.total >= 1);
    assert.ok(body.data.length <= 5);

    const listed = body.data.find((item: { id: string }) => item.id === survey.id);
    assert.deepEqual(listed, {
      id: survey.id,
      name: "Barrio Norte",
      notes: "Primer recorrido",
      createdAt: listed.createdAt,
      totals: { poles: 3, connections: 3, photos: 2 },
    });
  });

  test("devuelve el grafo completo de un levantamiento", async () => {
    const response = await authFetch(`/surveys/${survey.id}`);
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 200);
    assert.equal(body.message, "Levantamiento obtenido correctamente");
    assert.equal(body.data.id, survey.id);
    assert.deepEqual(body.data.totals, { poles: 3, connections: 3, photos: 2 });

    const p1 = body.data.poles.find((pole: { id: string }) => pole.id === poleId("p1"));
    assert.equal(p1.code, "A-01");
    assert.equal(p1.type, "POSTE_10");
    assert.equal(p1.latitude, -34.9011);
    assert.equal(p1.longitude, -56.1645);
    assert.deepEqual(
      p1.photos.map((photo: { fileName: string }) => photo.fileName).sort(),
      ["IMG_0001.jpg", "IMG_0002.jpg"],
    );

    const p2 = body.data.poles.find((pole: { id: string }) => pole.id === poleId("p2"));
    assert.equal(p2.code, null);
    assert.equal(p2.type, "POSTE_8_7");
    assert.deepEqual(p2.photos, []);

    assert.deepEqual(
      body.data.connections
        .map((connection: { fromPoleId: string; toPoleId: string; cableType: string }) =>
          [connection.fromPoleId, connection.toPoleId, connection.cableType].join(" "),
        )
        .sort(),
      [
        [poleId("p1"), poleId("p2"), "ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_BT_N"].join(" "),
        [poleId("p2"), poleId("p3"), "CONDUCTOR_BICAPA_AAAC_35_MM2_3_FAS_MT"].join(" "),
        [poleId("p1"), poleId("p3"), "CONDUCTOR_BICAPA_AAAC_35_MM2_3_FAS_MT"].join(" "),
      ].sort(),
    );
  });

  test("responde 404 si el levantamiento no existe", async () => {
    const response = await authFetch(`/surveys/${randomUUID()}`);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      success: false,
      code: "SURVEY_NOT_FOUND",
      message: "No se encontró el levantamiento solicitado",
      errors: null,
    });
  });

  test("responde 400 si el id no es un UUID", async () => {
    const response = await authFetch("/surveys/no-es-uuid");
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 400);
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.deepEqual(body.errors, { id: "El id del levantamiento debe ser un UUID válido" });
  });

  test("responde 400 si la paginación no es válida", async () => {
    const response = await authFetch("/surveys?pageSize=500");
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 400);
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.deepEqual(Object.keys(body.errors), ["pageSize"]);
  });
});

describe("GET /surveys/:id/photos/:photoId", () => {
  const photoBytes = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10];
  let surveyId: string;
  let otherSurveyId: string;
  let photo: { id: string; fileName: string };

  before(async () => {
    const withPhotos = await postSurvey(
      surveyForm(validSurvey, { "foto-1": jpeg("Poste 01 (frente).jpg"), "foto-2": jpeg("IMG_0002.jpg") }),
    );
    const withoutPhotos = await postSurvey(
      surveyForm({ name: "Sin fotos", poles: [{ ref: "p1", latitude: -34.9, longitude: -56.1 }] }),
    );
    assert.equal(withPhotos.status, 201);
    assert.equal(withoutPhotos.status, 201);
    surveyId = withPhotos.body.data.id;
    otherSurveyId = withoutPhotos.body.data.id;
    createdSurveyIds.push(surveyId, otherSurveyId);

    const detail = (await (await authFetch(`/surveys/${surveyId}`)).json()) as Record<string, any>;
    const p1 = detail.data.poles.find((pole: { code: string | null }) => pole.code === "A-01");
    photo = p1.photos.find((candidate: { fileName: string }) => candidate.fileName === "Poste 01 (frente).jpg");
    assert.ok(photo);
  });

  test("entrega el archivo de la foto con su tipo de contenido", async () => {
    const response = await authFetch(`/surveys/${surveyId}/photos/${photo.id}`);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/jpeg");
    assert.equal(response.headers.get("content-length"), String(photoBytes.length));
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(
      response.headers.get("content-disposition"),
      `inline; filename*=UTF-8''${encodeURIComponent("Poste 01 (frente).jpg")}`,
    );
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], photoBytes);
  });

  test("responde 404 si la foto no existe o pertenece a otro levantamiento", async () => {
    for (const path of [`/surveys/${surveyId}/photos/${randomUUID()}`, `/surveys/${otherSurveyId}/photos/${photo.id}`]) {
      const response = await authFetch(path);

      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), {
        success: false,
        code: "PHOTO_NOT_FOUND",
        message: "No se encontró la foto solicitada",
        errors: null,
      });
    }
  });

  test("responde 400 si el id de la foto no es un UUID", async () => {
    const response = await authFetch(`/surveys/${surveyId}/photos/no-es-uuid`);
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 400);
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.deepEqual(body.errors, { photoId: "El id de la foto debe ser un UUID válido" });
  });
});

describe("GET /surveys/:id/geojson", () => {
  let survey: { id: string; poles: { ref: string; id: string }[] };

  before(async () => {
    const { status, body } = await postSurvey(
      surveyForm({ ...validSurvey, name: "Línea Ñandú Norte" }, { "foto-1": jpeg("IMG_0001.jpg"), "foto-2": jpeg("IMG_0002.jpg") }),
    );
    assert.equal(status, 201);
    survey = body.data;
    createdSurveyIds.push(survey.id);
  });

  function poleId(ref: string): string {
    const pole = survey.poles.find((candidate) => candidate.ref === ref);
    assert.ok(pole);
    return pole.id;
  }

  test("descarga el levantamiento como archivo GeoJSON", async () => {
    const response = await authFetch(`/surveys/${survey.id}/geojson`);

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "application/geo+json; charset=utf-8");
    assert.equal(
      response.headers.get("content-disposition"),
      `attachment; filename="linea-nandu-norte-${survey.id.slice(0, 8)}.geojson"`,
    );

    const geoJson = (await response.json()) as Record<string, any>;
    assert.equal(geoJson.type, "FeatureCollection");
    assert.equal(geoJson.name, "Línea Ñandú Norte");
    assert.equal(geoJson.survey.id, survey.id);

    const poles = geoJson.features.filter((feature: any) => feature.properties.featureType === "pole");
    const connections = geoJson.features.filter((feature: any) => feature.properties.featureType === "connection");
    assert.equal(poles.length, 3);
    assert.equal(connections.length, 3);

    const p1 = poles.find((feature: any) => feature.id === poleId("p1"));
    assert.deepEqual(p1.geometry, { type: "Point", coordinates: [-56.1645, -34.9011] });
    assert.equal(p1.properties.code, "A-01");
    assert.equal(p1.properties.type, "POSTE_10");
    assert.equal(p1.properties.photoCount, 2);
    for (const photo of p1.properties.photos) {
      assert.equal(photo.url, `/surveys/${survey.id}/photos/${photo.id}`);
    }

    const p1ToP2 = connections.find(
      (feature: any) => feature.properties.fromPoleId === poleId("p1") && feature.properties.toPoleId === poleId("p2"),
    );
    assert.deepEqual(p1ToP2.geometry, {
      type: "LineString",
      coordinates: [
        [-56.1645, -34.9011],
        [-56.165, -34.9015],
      ],
    });
    assert.equal(p1ToP2.properties.cableType, "ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_BT_N");
    assert.equal(p1ToP2.properties.fromPoleCode, "A-01");
    assert.equal(p1ToP2.properties.toPoleCode, null);
  });

  test("responde 404 si el levantamiento no existe", async () => {
    const response = await authFetch(`/surveys/${randomUUID()}/geojson`);

    assert.equal(response.status, 404);
    assert.equal(((await response.json()) as Record<string, any>).code, "SURVEY_NOT_FOUND");
  });

  test("permite que el admin web descargue el archivo y lea su nombre", { skip: !env.corsOrigins[0] }, async () => {
    const origin = env.corsOrigins[0] as string;
    const response = await authFetch(`/surveys/${survey.id}/geojson`, { headers: { Origin: origin } });

    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("access-control-expose-headers"), "Content-Disposition");
  });

  test("no habilita CORS para orígenes desconocidos", async () => {
    const response = await authFetch(`/surveys/${survey.id}/geojson`, {
      headers: { Origin: "https://desconocido.example" },
    });

    assert.equal(response.headers.get("access-control-allow-origin"), null);
  });
});

describe("PATCH /surveys/:id", () => {
  test("actualiza el tipo de poste, el tipo de cable y los datos del levantamiento", async () => {
    const created = await postSurvey(
      surveyForm(validSurvey, { "foto-1": jpeg("IMG_0001.jpg"), "foto-2": jpeg("IMG_0002.jpg") }),
    );
    assert.equal(created.status, 201);
    createdSurveyIds.push(created.body.data.id);

    const detailResponse = await authFetch(`/surveys/${created.body.data.id}`);
    const detail = (await detailResponse.json()) as Record<string, any>;
    const pole = detail.data.poles.find((candidate: { code: string | null }) => candidate.code === "A-01");
    const otherPole = detail.data.poles.find((candidate: { code: string | null }) => candidate.code === null);
    const connection = detail.data.connections.find(
      (candidate: { fromPoleId: string }) => candidate.fromPoleId === pole.id && candidate.toPoleId === otherPole.id,
    );

    const response = await authFetch(`/surveys/${created.body.data.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Barrio Norte editado",
        notes: null,
        poles: [{ id: pole.id, type: "POSTE_15" }],
        connections: [{ id: connection.id, cableType: "ALAMBRE_CU_DURO_DES_6_AWG_3_FAS_MT" }],
      }),
    });
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.message, "Levantamiento actualizado correctamente");
    assert.equal(body.data.name, "Barrio Norte editado");
    assert.equal(body.data.notes, null);

    const updatedPole = body.data.poles.find((candidate: { id: string }) => candidate.id === pole.id);
    assert.equal(updatedPole.type, "POSTE_15");
    assert.equal(updatedPole.code, "A-01");
    assert.equal(updatedPole.latitude, -34.9011);
    assert.equal(updatedPole.longitude, -56.1645);
    assert.equal(updatedPole.photos.length, 2);

    const updatedConnection = body.data.connections.find((candidate: { id: string }) => candidate.id === connection.id);
    assert.equal(updatedConnection.cableType, "ALAMBRE_CU_DURO_DES_6_AWG_3_FAS_MT");

    const unchangedPole = body.data.poles.find((candidate: { id: string }) => candidate.id === otherPole.id);
    assert.equal(unchangedPole.type, "POSTE_8_7");
  });

  test("responde 404 si el levantamiento o un poste no existen", async () => {
    const missingSurvey = await authFetch(`/surveys/${randomUUID()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Otro nombre" }),
    });
    assert.equal(missingSurvey.status, 404);
    assert.equal(((await missingSurvey.json()) as Record<string, any>).code, "SURVEY_NOT_FOUND");

    const created = await postSurvey(surveyForm({ name: "Sin cambios", poles: [{ ref: "p1", latitude: -34.9, longitude: -56.1 }] }));
    assert.equal(created.status, 201);
    createdSurveyIds.push(created.body.data.id);

    const response = await authFetch(`/surveys/${created.body.data.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ poles: [{ id: randomUUID(), type: "POSTE_10" }] }),
    });
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 404);
    assert.equal(body.code, "SURVEY_ITEM_NOT_FOUND");
    assert.equal(body.errors["poles.0.id"], "No se encontró el poste en este levantamiento");
  });

  test("rechaza un cuerpo vacío o un tipo de poste inválido", async () => {
    const created = await postSurvey(surveyForm({ name: "Validación", poles: [{ ref: "p1", latitude: -34.9, longitude: -56.1 }] }));
    assert.equal(created.status, 201);
    createdSurveyIds.push(created.body.data.id);
    const detail = (await (await authFetch(`/surveys/${created.body.data.id}`)).json()) as Record<string, any>;

    const empty = await authFetch(`/surveys/${created.body.data.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(empty.status, 400);
    assert.equal(((await empty.json()) as Record<string, any>).code, "VALIDATION_ERROR");

    const invalid = await authFetch(`/surveys/${created.body.data.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ poles: [{ id: detail.data.poles[0].id, type: "POSTE_X" }] }),
    });
    const body = (await invalid.json()) as Record<string, any>;
    assert.equal(invalid.status, 400);
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.ok(body.errors["poles.0.type"]);
  });
});

describe("DELETE /surveys/:id", () => {
  test("elimina el levantamiento, su grafo y sus fotos", async () => {
    const created = await postSurvey(
      surveyForm(validSurvey, { "foto-1": jpeg("IMG_0001.jpg"), "foto-2": jpeg("IMG_0002.jpg") }),
    );
    assert.equal(created.status, 201);
    const surveyId = created.body.data.id as string;

    const photos = await prisma.fotoPoste.findMany({
      where: { poste: { levantamientoId: surveyId } },
      select: { claveArchivo: true },
    });
    assert.equal(photos.length, 2);

    const response = await authFetch(`/surveys/${surveyId}`, { method: "DELETE" });
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");

    const missing = await authFetch(`/surveys/${surveyId}`);
    assert.equal(missing.status, 404);
    assert.equal(await prisma.poste.count({ where: { levantamientoId: surveyId } }), 0);
    assert.equal(await prisma.conexion.count({ where: { levantamientoId: surveyId } }), 0);
    for (const photo of photos) {
      assert.equal(await fileExists(photo.claveArchivo), false);
    }
  });

  test("responde 404 si el levantamiento no existe", async () => {
    const response = await authFetch(`/surveys/${randomUUID()}`, { method: "DELETE" });

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      success: false,
      code: "SURVEY_NOT_FOUND",
      message: "No se encontró el levantamiento solicitado",
      errors: null,
    });
  });

  test("responde 400 si el id no es un UUID", async () => {
    const response = await authFetch("/surveys/no-es-uuid", { method: "DELETE" });
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 400);
    assert.equal(body.code, "VALIDATION_ERROR");
    assert.deepEqual(body.errors, { id: "El id del levantamiento debe ser un UUID válido" });
  });
});

test("las rutas inexistentes responden 404 con el formato estándar", async () => {
  const response = await fetch(`${baseUrl}/no-existe`);

  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    success: false,
    code: "ROUTE_NOT_FOUND",
    message: "La ruta solicitada no existe",
    errors: null,
  });
});
