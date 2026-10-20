#!/bin/sh
set -eu

echo "Esperando PostgreSQL y aplicando migraciones..."
npx prisma migrate deploy

echo "Iniciando GeoPoste API..."
exec npx tsx src/server.ts