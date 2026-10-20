import type { RolUsuario } from "../../generated/prisma/client.js";
import { prisma } from "../../infrastructure/prisma.js";

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  nombre: string;
  rol: RolUsuario;
  activo: boolean;
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  return prisma.usuario.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      nombre: true,
      rol: true,
      activo: true,
    },
  });
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  return prisma.usuario.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      nombre: true,
      rol: true,
      activo: true,
    },
  });
}

export async function createRefreshToken(input: {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}): Promise<void> {
  await prisma.refreshToken.create({
    data: {
      usuarioId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
    },
  });
}

export async function findValidRefreshToken(tokenHash: string): Promise<{
  id: string;
  usuarioId: string;
  expiresAt: Date;
} | null> {
  const token = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      usuarioId: true,
      expiresAt: true,
      revokedAt: true,
    },
  });

  if (!token || token.revokedAt || token.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  return {
    id: token.id,
    usuarioId: token.usuarioId,
    expiresAt: token.expiresAt,
  };
}

export async function revokeRefreshToken(tokenHash: string): Promise<boolean> {
  const result = await prisma.refreshToken.updateMany({
    where: { tokenHash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count > 0;
}

export async function revokeRefreshTokenById(id: string): Promise<void> {
  await prisma.refreshToken.update({
    where: { id },
    data: { revokedAt: new Date() },
  });
}
