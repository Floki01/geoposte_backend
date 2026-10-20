CREATE EXTENSION IF NOT EXISTS postgis;

-- CreateEnum
CREATE TYPE "estado_levantamiento" AS ENUM ('EN_CURSO', 'COMPLETADO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "tipo_poste" AS ENUM ('POSTE_8_7', 'POSTE_10', 'POSTE_11_5', 'POSTE_13_5', 'POSTE_15', 'POSTE_17_5');

-- CreateEnum
CREATE TYPE "tipo_cable" AS ENUM ('ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_BT_N', 'ALAMBRE_CU_DURO_DES_6_AWG_2_FAS_BT_N', 'ALAMBRE_CU_DURO_DES_6_AWG_3_FAS_BT_N', 'CABLE_ALU_AIS_XLPE_PREENS_1X25_25_1_FAS_BT_N', 'CABLE_ALU_AIS_XLPE_PREENS_1X25_25_2_FAS_BT_N', 'CABLE_ALU_AIS_XLPE_BT_3X50_50_MM2_3_FAS_BT_N', 'ALAMBRE_CU_DURO_DES_6_AWG_1_FAS_MT', 'ALAMBRE_CU_DURO_DES_6_AWG_2_FAS_MT', 'ALAMBRE_CU_DURO_DES_6_AWG_3_FAS_MT', 'CABLE_ALU_AIS_XLPE_AAAC_4_AWG_1_FAS_MT', 'CABLE_ALU_AIS_XLPE_AAAC_4_AWG_2_FAS_MT', 'CABLE_ALU_AIS_XLPE_AAAC_4_AWG_3_FAS_MT', 'CONDUCTOR_BICAPA_AAAC_35_MM2_1_FAS_MT', 'CONDUCTOR_BICAPA_AAAC_35_MM2_2_FAS_MT', 'CONDUCTOR_BICAPA_AAAC_35_MM2_3_FAS_MT');

-- CreateTable
CREATE TABLE "levantamientos" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "nombre" VARCHAR(150) NOT NULL,
    "estado" "estado_levantamiento" NOT NULL DEFAULT 'EN_CURSO',
    "observaciones" TEXT,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completado_en" TIMESTAMPTZ(6),

    CONSTRAINT "levantamientos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "postes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "levantamiento_id" UUID NOT NULL,
    "codigo" VARCHAR(100),
    "tipo" "tipo_poste" NOT NULL DEFAULT 'POSTE_8_7',
    "ubicacion" geography(Point, 4326) NOT NULL,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "postes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fotos_poste" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "poste_id" UUID NOT NULL,
    "clave_archivo" VARCHAR(500) NOT NULL,
    "nombre_archivo" VARCHAR(255) NOT NULL,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fotos_poste_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conexiones" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "levantamiento_id" UUID NOT NULL,
    "poste_origen_id" UUID NOT NULL,
    "poste_destino_id" UUID NOT NULL,
    "tipo" "tipo_cable" NOT NULL,
    "creado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conexiones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "postes_levantamiento_id_idx" ON "postes"("levantamiento_id");

-- CreateIndex
CREATE UNIQUE INDEX "postes_id_levantamiento_id_key" ON "postes"("id", "levantamiento_id");

-- CreateIndex
CREATE INDEX "fotos_poste_poste_id_idx" ON "fotos_poste"("poste_id");

-- CreateIndex
CREATE INDEX "conexiones_levantamiento_id_idx" ON "conexiones"("levantamiento_id");

-- CreateIndex
CREATE INDEX "conexiones_poste_origen_id_idx" ON "conexiones"("poste_origen_id");

-- CreateIndex
CREATE INDEX "conexiones_poste_destino_id_idx" ON "conexiones"("poste_destino_id");

-- AddForeignKey
ALTER TABLE "postes" ADD CONSTRAINT "postes_levantamiento_id_fkey" FOREIGN KEY ("levantamiento_id") REFERENCES "levantamientos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fotos_poste" ADD CONSTRAINT "fotos_poste_poste_id_fkey" FOREIGN KEY ("poste_id") REFERENCES "postes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conexiones" ADD CONSTRAINT "conexiones_levantamiento_id_fkey" FOREIGN KEY ("levantamiento_id") REFERENCES "levantamientos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conexiones" ADD CONSTRAINT "conexiones_poste_origen_id_levantamiento_id_fkey" FOREIGN KEY ("poste_origen_id", "levantamiento_id") REFERENCES "postes"("id", "levantamiento_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conexiones" ADD CONSTRAINT "conexiones_poste_destino_id_levantamiento_id_fkey" FOREIGN KEY ("poste_destino_id", "levantamiento_id") REFERENCES "postes"("id", "levantamiento_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "conexiones" ADD CONSTRAINT "conexion_postes_distintos" CHECK ("poste_origen_id" <> "poste_destino_id");

CREATE INDEX "postes_ubicacion_idx" ON "postes" USING GIST ("ubicacion");
