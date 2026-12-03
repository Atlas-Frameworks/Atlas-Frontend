export interface AtlasImportResult {
  artifactId: string;
  version: string;
  imported: boolean;
  dryRun: boolean;
  registryRevision: string;
}
