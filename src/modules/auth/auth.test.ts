import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, describe, test } from "node:test";
import bcrypt from "bcryptjs";
import { app } from "../../app.js";
import { prisma } from "../../infrastructure/prisma.js";

let server: Server;
let baseUrl: string;
const email = `auth-test-${randomUUID()}@example.com`;
const password = "AuthPassword123!";

before(async () => {
  await prisma.usuario.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 4),
      nombre: "Auth Tester",
      rol: "FIELD",
    },
  });

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await prisma.usuario.deleteMany({ where: { email } });
  await prisma.$disconnect();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("POST /auth/login", () => {
  test("devuelve access y refresh token con credenciales válidas", async () => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const body = (await response.json()) as Record<string, any>;

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.user.email, email);
    assert.equal(body.data.user.role, "FIELD");
    assert.equal(typeof body.data.accessToken, "string");
    assert.equal(typeof body.data.refreshToken, "string");
  });

  test("rechaza credenciales inválidas", async () => {
    const response = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "wrong-password" }),
    });

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      success: false,
      code: "INVALID_CREDENTIALS",
      message: "Email o contraseña incorrectos",
      errors: null,
    });
  });
});

describe("POST /auth/refresh y logout", () => {
  test("renueva la sesión y luego invalida el refresh token", async () => {
    const loginResponse = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const loginBody = (await loginResponse.json()) as Record<string, any>;
    const refreshToken = loginBody.data.refreshToken as string;

    const refreshResponse = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    const refreshBody = (await refreshResponse.json()) as Record<string, any>;

    assert.equal(refreshResponse.status, 200);
    assert.equal(typeof refreshBody.data.accessToken, "string");
    assert.notEqual(refreshBody.data.refreshToken, refreshToken);

    const reuseResponse = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    assert.equal(reuseResponse.status, 401);

    const logoutResponse = await fetch(`${baseUrl}/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: refreshBody.data.refreshToken }),
    });
    assert.equal(logoutResponse.status, 200);

    const afterLogout = await fetch(`${baseUrl}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: refreshBody.data.refreshToken }),
    });
    assert.equal(afterLogout.status, 401);
  });
});
