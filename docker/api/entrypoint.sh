#!/bin/sh
set -eu

echo "Esperando PostgreSQL y aplicando migraciones..."
i=0
until npx prisma migrate deploy; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "No se pudo conectar a la base de datos tras varios intentos."
    exit 1
  fi
  echo "Base de datos aún no lista (intento $i/30). Reintentando..."
  sleep 2
done

echo "Iniciando GeoPoste API..."
exec npx tsx src/server.ts
