const ENVIRONMENT_KEYS = [
  ...['', 'SOURCE_', 'TARGET_'].flatMap((scope) => [
    `ATLAS_${scope}STORAGE_API_URL`,
    `ATLAS_${scope}STORAGE_KEY_PREFIX`,
    `ATLAS_${scope}REGISTRY_URL`,
    `ATLAS_${scope}ARTIFACTORY_REPOSITORY`,
    `ATLAS_${scope}ARTIFACTORY_ACCESS_TOKEN`,
    `ATLAS_${scope}ARTIFACTORY_LOCK_RESOURCE`,
    `ATLAS_${scope}ARTIFACTORY_REQUEST_TIMEOUT_MS`,
    `ATLAS_${scope}ARTIFACTORY_MAX_BUFFERED_BYTES`,
  ]),
  'ATLAS_PUBLICATION_LOCK',
];

export class ArtifactoryOptionsDriver {
  private readonly original = new Map(
    ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]),
  );

  constructor() {
    for (const key of ENVIRONMENT_KEYS) delete process.env[key];
  }

  readonly given = {
    environment: (environment: NodeJS.ProcessEnv) => {
      Object.assign(process.env, environment);

      return this;
    },
  };

  readonly when = {
    environmentRestored: () => {
      for (const [key, value] of this.original) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}
