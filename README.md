# GeoPoste backend

API en Express y TypeScript. La infraestructura local corre con Docker Compose. El modelo de datos todavía no está definido: Prisma queda configurado, sin entidades de negocio.

## Infraestructura

Arrancar:

```bash
docker compose up -d
```

Detener:

```bash
docker compose down
```

Ver contenedores:

```bash
docker compose ps
```

`docker compose down` no borra los volúmenes. Los datos de PostgreSQL y del almacenamiento de objetos quedan en los volúmenes `postgres_data` y `minio_data`.

### Servicios

| Servicio | Dirección |
| --- | --- |
| PostgreSQL + PostGIS | `localhost:5432` |
| API de almacenamiento de objetos | `localhost:9000` |
| Consola de almacenamiento | `localhost:9001` |

Base de datos local: `geoposte`, usuario `geoposte`, contraseña `geoposte`.

La imagen oficial `minio/minio` ya no se puede descargar sin autenticación. El servicio `minio` usa `pgsty/silo`, un servidor compatible con la API y la consola de MinIO. Las credenciales salen de `.env`.

Copia `.env.example` a `.env` si todavía no existe. `.env` no se sube al repositorio.

## Prisma

Validar el esquema:

```bash
npm run prisma:validate
```

Generar el cliente:

```bash
npm run prisma:generate
```

Abrir Prisma Studio:

```bash
npm run prisma:studio
```

Aplicar migraciones cuando existan modelos:

```bash
npm run prisma:migrate
```

El cliente se genera en `src/generated/prisma` y se importa desde `src/infrastructure/prisma.ts`. No hay migraciones ni tablas de dominio todavía.

## API

```bash
npm run dev
```

`GET http://localhost:3000/health` responde `{ "status": "ok" }`.

## Producción / Coolify

El archivo `docker-compose.yml` es solo para desarrollo local.

Para desplegar usá `docker-compose.prod.yml` + `Dockerfile`:

1. En Coolify: **New Resource → Docker Compose**.
2. Apuntá al repo y seleccioná `docker-compose.prod.yml`.
3. Cargá las variables de `.env.production.example` (passwords y `JWT_ACCESS_SECRET` fuertes).
4. Publicá el dominio sobre el servicio `api` (puerto **3000**).
5. Postgres y MinIO quedan en la red interna (sin puertos públicos).

Al arrancar, el contenedor `api` ejecuta `prisma migrate deploy` y después levanta el servidor.

Crear el primer usuario (con el stack ya arriba):

```bash
docker compose -f docker-compose.prod.yml exec api npm run create-user -- admin@tudominio.com "PasswordSegura" "Admin" ADMIN
```
