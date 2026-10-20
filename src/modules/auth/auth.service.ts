import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { StringValue } from "ms";
import { env } from "../../config/env.js";
import { AppError } from "../../shared/app-error.js";
import {
  createRefreshToken,
  findUserByEmail,
  findUserById,
  findValidRefreshToken,
  revokeRefreshToken,
  revokeRefreshTokenById,
  type UserRecord,
} from "./auth.repository.js";
import type { AuthSession, AuthUser } from "./auth.types.js";
import type { LoginInput } from "./auth.validation.js";

const BCRYPT_ROUNDS = 12;

interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: AuthUser["role"];
}

function toAuthUser(user: UserRecord): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.nombre,
    role: user.rol,
  };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function signAccessToken(user: AuthUser): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };

  return jwt.sign(payload, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn as StringValue,
  });
}

async function issueSession(user: UserRecord): Promise<AuthSession> {
  const authUser = toAuthUser(user);
  const accessToken = signAccessToken(authUser);
  const refreshToken = randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + env.jwt.refreshExpiresInDays * 24 * 60 * 60 * 1000);

  await createRefreshToken({
    userId: user.id,
    tokenHash: hashToken(refreshToken),
    expiresAt,
  });

  return {
    accessToken,
    refreshToken,
    expiresIn: env.jwt.accessExpiresIn,
    user: authUser,
  };
}

export async function login(input: LoginInput): Promise<AuthSession> {
  const user = await findUserByEmail(input.email);

  if (!user || !user.activo) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Email o contraseña incorrectos");
  }

  const passwordMatches = await bcrypt.compare(input.password, user.passwordHash);
  if (!passwordMatches) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Email o contraseña incorrectos");
  }

  return issueSession(user);
}

export async function refreshSession(refreshToken: string): Promise<AuthSession> {
  const stored = await findValidRefreshToken(hashToken(refreshToken));
  if (!stored) {
    throw new AppError(401, "INVALID_REFRESH_TOKEN", "El refresh token no es válido o expiró");
  }

  const user = await findUserById(stored.usuarioId);
  if (!user || !user.activo) {
    await revokeRefreshTokenById(stored.id);
    throw new AppError(401, "INVALID_REFRESH_TOKEN", "El refresh token no es válido o expiró");
  }

  await revokeRefreshTokenById(stored.id);
  return issueSession(user);
}

export async function logout(refreshToken: string): Promise<void> {
  await revokeRefreshToken(hashToken(refreshToken));
}

export function verifyAccessToken(token: string): AuthUser {
  try {
    const payload = jwt.verify(token, env.jwt.accessSecret) as AccessTokenPayload;

    if (!payload.sub || !payload.email || !payload.name || !payload.role) {
      throw new AppError(401, "UNAUTHORIZED", "Token de acceso inválido");
    }

    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(401, "UNAUTHORIZED", "Token de acceso inválido o expirado");
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}
