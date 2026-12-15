ALTER TABLE "projects" ADD COLUMN "servicehub_source_id" TEXT;
CREATE UNIQUE INDEX "projects_servicehub_source_id_key" ON "projects"("servicehub_source_id");
