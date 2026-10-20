/*
  Warnings:

  - You are about to drop the column `completado_en` on the `levantamientos` table. All the data in the column will be lost.
  - You are about to drop the column `estado` on the `levantamientos` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "levantamientos" DROP COLUMN "completado_en",
DROP COLUMN "estado";

-- DropEnum
DROP TYPE "estado_levantamiento";
