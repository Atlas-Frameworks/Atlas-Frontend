export type AtlasImportStatus = 'imported' | 'already-imported' | 'importable';

export interface AtlasImportResult {
  artifactId: string;
  version: string;
  status: AtlasImportStatus;
  registryRevision: string;
}
