import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./infrastructure/prisma.js";

const server = app.listen(env.port, () => {
  console.log(`Servidor escuchando en http://localhost:${env.port}`);
});

function shutdown(): void {
  server.close(() => {
    prisma
      .$disconnect()
      .catch((error: unknown) => console.error("Error al cerrar la conexión con la base de datos", error))
      .finally(() => process.exit(0));
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
