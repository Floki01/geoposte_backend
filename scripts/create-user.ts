import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/infrastructure/prisma.js";

const email = process.argv[2]?.trim().toLowerCase();
const password = process.argv[3];
const name = process.argv[4]?.trim() || "Administrador";
const role = (process.argv[5]?.trim().toUpperCase() || "ADMIN") as "ADMIN" | "FIELD";

if (!email || !password) {
  console.error("Uso: npx tsx scripts/create-user.ts <email> <password> [nombre] [ADMIN|FIELD]");
  process.exit(1);
}

if (role !== "ADMIN" && role !== "FIELD") {
  console.error('El rol debe ser "ADMIN" o "FIELD"');
  process.exit(1);
}

const passwordHash = await bcrypt.hash(password, 12);

const user = await prisma.usuario.upsert({
  where: { email },
  create: {
    email,
    passwordHash,
    nombre: name,
    rol: role,
  },
  update: {
    passwordHash,
    nombre: name,
    rol: role,
    activo: true,
  },
  select: { id: true, email: true, nombre: true, rol: true },
});

console.log("Usuario listo:", user);
await prisma.$disconnect();
