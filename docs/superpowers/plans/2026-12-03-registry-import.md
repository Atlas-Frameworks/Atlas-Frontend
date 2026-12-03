# Registry Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `atlas import <artifact> --version <selector>`, which copies one published release from a source registry into a target registry and registers it in the target `registry.json`, without changing any existing command.

**Architecture:** Storage readers gain an optional `scope` (`'source' | 'target'`) that inserts `SOURCE_`/`TARGET_` into every `ATLAS_*` environment name and `source-`/`target-` into every flag; with no scope they read exactly the names they read today. A new `packages/cli/src/import/` module reads the release from the source storage, verifies every byte against the manifest, and writes it to the target with the existing `uploadAndVerify`, `publishArtifact`, `writeRegistry` and lease helpers.

**Tech Stack:** TypeScript (ESM, `.js` relative imports), Node, Jest 29 with `--experimental-vm-modules`, `@faker-js/faker`, `@atlas/testkit`.

**Spec:** `docs/superpowers/specs/2026-12-03-registry-import-design.md`

## Global Constraints

- Existing commands (`publish`, `deploy`, `remove-preview`, `prune-previews`, `dev`, `verify`), the runtime, bootstrap and Columbus keep their behavior, flags, environment variables, defaults, error messages and storage layout. Every existing spec passes unchanged; do not edit an existing `it` to make it pass.
- Cross-registry `deploy` (`--source-registry-url` / `--target-registry-url`) stays as it is.
- Import copies releases only; previews are rejected.
- Import settings carry a `SOURCE` or `TARGET` prefix; import never reads the unprefixed storage settings. `atlas.registry.ts` `storage`, when set, still overrides the target storage.
- Files are written create-only; an existing release with a different digest fails the import and changes nothing.
- The last imported release becomes `latest` (reuse `publishArtifact` unchanged).
- Tests follow the `writing-atlas-tests` skill and `AGENTS.md` "TypeScript tests". No comments in code. Blank line before every `return`. Object parameters unless a function takes one parameter. No `as` casts.
- Run one spec while iterating: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern=<path>` from the repo root. Run `pnpm --filter @atlas/cli test` once per task before committing. Never pass `--maxWorkers`.
- After each task's code changes, run `graphify update .` from the repo root.

## Review Focus

- Source manifest bytes that do not match the registry descriptor digest: import fails before any target write.
- A payload file whose source bytes do not match the manifest's digest or size: import fails before any target write.
- A target that already lists the release with the same digest: import succeeds, reports "already imported", writes nothing.
- A target that already lists the release with a different digest: import fails before uploading any file.
- Scoped settings set while unscoped ones are missing, and the reverse: import reads only the prefixed names, and existing commands read only the unprefixed names.

---

### Task 1: Scoped storage settings

**Files:**
- Modify: `packages/cli/src/publication/storage-environment/storage-environment.ts`
- Modify: `packages/cli/src/publication/artifactory-options/artifactory-options.ts`
- Modify: `packages/cli/src/publication/publication-storage/publication-storage.ts`
- Modify: `packages/cli/src/publication/index.ts`
- Test: `packages/cli/src/publication/storage-environment/storage-environment.specs.ts` (+ its driver)
- Create test: `packages/cli/src/publication/artifactory-options/artifactory-options.specs.ts` (+ driver for `process.env`)
- Test: `packages/cli/src/publication/publication-storage/publication-storage.specs.ts` (+ its driver)

**Interfaces:**
- Produces: `export type StorageScope = 'source' | 'target'` in `storage-environment.ts`.
- Produces: `scopedEnvironmentName({ name, scope }: { name: string; scope?: StorageScope }): string` — `ATLAS_S3_BUCKET` → `ATLAS_SOURCE_S3_BUCKET`; names not starting with `ATLAS_` (`AWS_REGION`, `AWS_DEFAULT_REGION`) and `ATLAS_PUBLICATION_LOCK` are returned unchanged; no scope returns `name`.
- Produces: `scopedFlag({ flag, scope }: { flag: string; scope?: StorageScope }): string` — `bucket` → `source-bucket`.
- Produces: `selectStorageFromEnvironment(args: CliArguments | undefined, scope?: StorageScope)`, `requiredStorageValue({ args, flag, environmentName, scope })`, `optionalStorageValue({ args, flag, environmentName, scope })`, `readArtifactoryOptionsFromEnvironment(args?: CliArguments, scope?: StorageScope)` — every environment and flag name they read goes through the two helpers.
- Produces: `createScopedPublicationStorage({ args, scope, storage }: { args: CliArguments; scope: StorageScope; storage?: AtlasPublicationStorageSource }): Promise<AtlasPublicationStorage>`, exported from `publication/index.ts`. `createPublicationStorage` keeps its signature and messages.

- [ ] **Step 1: Write failing tests**

In `storage-environment.specs.ts`, add under `describe('selectStorageFromEnvironment')`:
```ts
it('should select s3 with source bucket when source scope reads ATLAS_SOURCE_S3_BUCKET', () => {
  const bucket = faker.string.alphanumeric(12);

  driver.given.environment({ ATLAS_SOURCE_S3_BUCKET: bucket, ATLAS_S3_BUCKET: faker.string.alphanumeric(12) });

  expect(selectStorageFromEnvironment(driver.get.args(), 'source')).toStrictEqual({ provider: 's3', s3Options: expect.objectContaining({ bucket }) });
});

it('should return undefined when target scope has only unscoped settings', () => {
  driver.given.environment({ ATLAS_S3_BUCKET: faker.string.alphanumeric(12) });

  expect(selectStorageFromEnvironment(driver.get.args(), 'target')).toBeUndefined();
});

it('should read --target-bucket flag when target scope is selected', () => {
  const bucket = faker.string.alphanumeric(12);

  driver.given.argv(['--target-bucket', bucket]);

  expect(selectStorageFromEnvironment(driver.get.args(), 'target')).toStrictEqual({ provider: 's3', s3Options: expect.objectContaining({ bucket }) });
});
```
In the new `artifactory-options.specs.ts`:
- `should read ATLAS_SOURCE_ARTIFACTORY_ACCESS_TOKEN when source scope is selected`
- `should use the source storage api url as public url when source scope is selected` (`publicUrl` equals `ATLAS_SOURCE_STORAGE_API_URL`)
- `should use ATLAS_TARGET_REGISTRY_URL as public url when target scope is selected`
- `should require ATLAS_REGISTRY_URL when no scope is selected` (existing behavior pinned)
In `publication-storage.specs.ts`:
- `should name ATLAS_SOURCE_STORAGE in the not-configured hints when source scope has no settings` (rejects with `CliError` code `ATLAS_STORAGE_NOT_CONFIGURED`, hints contain `ATLAS_SOURCE_STORAGE` and `--source-storage`).

- [ ] **Step 2: Run tests, expect FAIL**

Run: `node --experimental-vm-modules node_modules/jest/bin/jest.js --config jest.config.json --testPathPattern='packages/cli/src/publication/(storage-environment|artifactory-options|publication-storage)'`
Expected: FAIL (scope parameter ignored / function missing).

- [ ] **Step 3: Implement scoping**

Thread `scope` through every `process.env[...]` and `args.flag(...)` in `storage-environment.ts` and `artifactory-options.ts` via `scopedEnvironmentName` / `scopedFlag`, including `ATLAS_STORAGE`, `--storage`, `ATLAS_S3_REGION`, `ATLAS_S3_FORCE_PATH_STYLE`, `ATLAS_S3_LOCK_MODE`, `ATLAS_STORAGE_ACCESS_KEY_ID`, `ATLAS_STORAGE_SECRET_ACCESS_KEY`, `ATLAS_STORAGE_SESSION_TOKEN`, `ATLAS_ARTIFACTORY_REQUEST_TIMEOUT_MS`, `ATLAS_ARTIFACTORY_MAX_BUFFERED_BYTES`, `ATLAS_ARTIFACTORY_LOCK_RESOURCE`. `readPositiveEnvironmentInteger` gets the scoped name from its caller. Artifactory `publicUrl`: no scope keeps `resolveArtifactoryPublicUrl` as is; `'target'` reads `--target-registry-url` / `ATLAS_TARGET_REGISTRY_URL` (required); `'source'` uses the resolved source `url`, since a read-only source never fetches its public URL. `createScopedPublicationStorage` reuses the private factory path with the scope and builds the not-configured hints from scoped names (`--source-storage s3 with --source-bucket (or set ATLAS_SOURCE_S3_BUCKET)`, etc.).

- [ ] **Step 4: Run tests, expect PASS**

Same command as Step 2, then `pnpm --filter @atlas/cli test`. Expected: all pass, including every pre-existing spec untouched.

- [ ] **Step 5: Commit**

```bash
git add packages/cli/src/publication
git commit -m "feat(cli): read storage settings with source and target prefixes"
```

### Task 2: Target registry root and publication exports

**Files:**
- Modify: `packages/cli/src/publication/registry-io/registry-io.ts`
- Modify: `packages/cli/src/publication/index.ts`
- Test: `packages/cli/src/publication/registry-io/registry-io.specs.ts` (+ driver)

**Interfaces:**
- Produces: `resolveTargetRegistryRoot(args: CliArguments): string` — reads `--target-registry-url` ?? `ATLAS_TARGET_REGISTRY_URL`, same validation and trimming as `resolvePublicRegistryRoot`; error `--target-registry-url or ATLAS_TARGET_REGISTRY_URL is required.` Both share one private parser.
- Produces: `verifyPublicRegistry({ args, config, expected, fetchResource, root })` — new optional `root: string`; when omitted it calls `resolvePublicRegistryRoot(args)` as today.
- Produces exports from `publication/index.ts`: `uploadAndVerify`, `type PublicationFiles`, `type PublicationFile`, `writeRegistry`, `verifyPublicRegistry`, `resolveTargetRegistryRoot`, `REGISTRY_PATH`, `readRegistryState` (already), `readRegistry` (already).

- [ ] **Step 1: Write failing tests**

- `should return trimmed target root when --target-registry-url is passed`
- `should reject http target root when it is not loopback` (message `Atlas public registry URL must use HTTPS outside loopback.`)
- `should fetch registry.json from given root when root is passed` (driver's fetch mock called with `${root}/registry.json`, while `ATLAS_REGISTRY_URL` holds a different generated URL)

- [ ] **Step 2: Run, expect FAIL** — `--testPathPattern='packages/cli/src/publication/registry-io'`

- [ ] **Step 3: Implement** the shared parser, `resolveTargetRegistryRoot`, the optional `root`, and the exports.

- [ ] **Step 4: Run, expect PASS**, then `pnpm --filter @atlas/cli test`.

- [ ] **Step 5: Commit** — `feat(cli): resolve target registry root for import`

### Task 3: Release reader

**Files:**
- Create: `packages/cli/src/import/release-files/release-files.ts`
- Test: `packages/cli/src/import/release-files/release-files.specs.ts` (no driver: source is an `InMemoryPublicationStorage` built in the spec from `publication-storage.testkit.ts`)

**Interfaces:**
- Consumes: `PublicationFiles`, `PublicationFile` (Task 2), `AtlasPublicationStorage`.
- Produces: `readReleaseFiles({ storage, descriptor, concurrency }: { storage: AtlasPublicationStorage; descriptor: AtlasManifestDescriptor; concurrency: number }): Promise<{ manifest: AtlasPublishedArtifactManifest; files: PublicationFiles }>`.
  - Manifest bytes from `descriptor.path`; must match `descriptor.size` and `descriptor.digest`, else `Atlas artifact descriptor ${path} failed integrity verification.`; parsed and checked with `assertPublishedArtifactManifest`; a manifest with `preview` is rejected with `Atlas import copies releases only; ${path} is a preview.`
  - Payload path is `${descriptor.path without '/manifest.json'}/${file.path}`; bytes must match `file.size` and `file.digest`, else `Atlas release file ${path} failed integrity verification.`; missing → `Atlas release file ${path} is missing from the source registry.`
  - Payload metadata `{ cacheControl: file.cacheControl, contentType: file.mediaType }`; manifest metadata `{ cacheControl: ATLAS_IMMUTABLE_CACHE_CONTROL, contentType: 'application/json' }`, bytes kept exactly as read.

- [ ] **Step 1: Write failing tests** — one `it` each: returns the manifest; returns payloads at release-prefixed paths with their bytes; rejects tampered manifest bytes; rejects a payload with a wrong digest; rejects a missing payload; rejects a preview manifest. Build fixtures with `anAppArtifactManifest` from `@atlas/testkit/internal` and `createManifestDescriptor` / `encodeManifestBytes` from `publication/index.js`.
- [ ] **Step 2: Run, expect FAIL** — `--testPathPattern='packages/cli/src/import/release-files'`
- [ ] **Step 3: Implement** with `forEachConcurrently` and `computeSha256Digest` from `shared/index.js`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(cli): read and verify a published release for import`

### Task 4: Import service

**Files:**
- Create: `packages/cli/src/import/types.ts`
- Create: `packages/cli/src/import/service/import.service.ts`
- Create: `packages/cli/src/import/index.ts`
- Test: `packages/cli/src/import/service/import-service.specs.ts` + `import-service.driver.ts`

**Interfaces:**
- Consumes: `createScopedPublicationStorage` (Task 1), `resolveTargetRegistryRoot`, `verifyPublicRegistry`, `uploadAndVerify`, `writeRegistry`, `readRegistry`, `readRegistryState`, `REGISTRY_PATH` (Task 2), `readReleaseFiles` (Task 3), plus existing `resolveRegistryArtifact`, `publishArtifact`, `withPublicationLease`, `verifyDeliveryWhileHeld`, `resolveParallelUploads`, `withExponentialRetry`, `CliError`.
- Produces in `types.ts`: `interface AtlasImportResult { artifactId: string; version: string; imported: boolean; dryRun: boolean; registryRevision: string }`.
- Produces: `class AtlasImportService { constructor(args: CliArguments, progress?: AtlasProgressReporter, storages?: { source?: AtlasPublicationStorage; target?: AtlasPublicationStorage }); run(artifactIdentifier: string, config?: AtlasRegistryConfig): Promise<AtlasImportResult> }`. Injected storages exist for the spec; when absent, source comes from `createScopedPublicationStorage({ args, scope: 'source' })` and target from `createScopedPublicationStorage({ args, scope: 'target', storage: config?.storage })`.

Order inside `runOnce` (wrapped by `withExponentialRetry`, same `onRetry` warning as deploy):
1. `--version` required (`--version is required.`). Resolve target root with `resolveTargetRegistryRoot` unless `config.verifyRegistry` is set.
2. Source `readRegistry`; missing → `Source registry.json is missing.` `resolveRegistryArtifact`; selector `latest` → `artifact.latest`, otherwise `artifact.releases[selector]`; none → `CliError` code `ATLAS_IMPORT_SELECTOR_INVALID`, message `Atlas selector "${selector}" is neither a published release nor latest for "${identifier}".`
3. `readReleaseFiles`.
4. Target `readRegistryState`; same kind+id+version with same digest → return `imported: false`, no writes; different digest → `Immutable release ${id}@${version} already exists in the target with a different digest.`
5. `--dry-run` → return `imported: false, dryRun: true` after steps 1–4.
6. `withPublicationLease(target)`: `uploadAndVerify`; when `target.verifyDelivery`, `config?.invalidate?.(paths)` then `verifyDeliveryWhileHeld`; re-read target state; `publishArtifact`; `writeRegistry` when changed; registry delivery as `publish.commitPublication` does.
7. `verifyPublicRegistry({ args, config, expected, root })`.

- [ ] **Step 1: Write failing tests** (driver arranges two `InMemoryPublicationStorage` instances, `process.env`, and a `fetch` mock for the public registry; the spec calls `new AtlasImportService(...).run(...)`):
  - `should write every release file to target paths when release is imported`
  - `should list release in target registry when release is imported`
  - `should set target latest to imported version when an older release is imported after a newer one`
  - `should resolve latest from source registry when latest is selected`
  - `should return imported false and write nothing when target already lists the same digest`
  - `should reject and upload nothing when target lists the version with a different digest`
  - `should reject with ATLAS_IMPORT_SELECTOR_INVALID when selector is a preview number`
  - `should write nothing when dry run is selected`
  - `should fetch registry.json from target registry url when import completes`
  - `should leave source storage unchanged when release is imported`
- [ ] **Step 2: Run, expect FAIL** — `--testPathPattern='packages/cli/src/import/service'`
- [ ] **Step 3: Implement** the service, `types.ts`, and `index.ts` exporting `AtlasImportService` and `type AtlasImportResult`.
- [ ] **Step 4: Run, expect PASS**, then `pnpm --filter @atlas/cli test`.
- [ ] **Step 5: Commit** — `feat(cli): add registry import service`

### Task 5: CLI command, help and docs

**Files:**
- Modify: `packages/cli/src/cli/registry-commands/registry-commands.ts`
- Modify: `packages/cli/src/shared/cli-error/cli-error.ts` (add `case 'import':` to the publication hint group)
- Modify: `packages/cli/src/help/content/root.ts`, `packages/cli/src/help/content/publication.ts`
- Test: `packages/cli/src/cli/cli-service.specs.ts` (+ driver: mock `AtlasImportService` the same way `AtlasDeployService` is mocked)
- Modify docs: `docs/reference/cli.md`, `docs/deploy/artifactory.md`, `docs/deploy/production-deployment.md`, `docs/reference/errors.md`

**Interfaces:**
- Consumes: `AtlasImportService`, `AtlasImportResult` (Task 4).
- `runRegistryCommand` handles `invocation.command === 'import' && invocation.subcommand`: `ui.heading(\`Import · ${artifact}\`)`, `loadAtlasRegistryConfig(args)`, run, then one of:
  - dry run: `Dry run complete: ${artifact} version ${version} can be imported. Storage was not changed.`
  - already there: `${artifact} version ${version} is already imported.`
  - imported: `Imported ${artifact} version ${version} in ${formatDuration(ms)}`
- Help: root entry `import` — `Copy one release from a source registry into a target registry`; command help lists `--version <selector>`, `--target-registry-url <url>`, `--source-storage <s3|artifactory>`, `--target-storage <s3|artifactory>`, `--registry-config <path>`, `--parallel-uploads <count>`, `--dry-run`, and the example `atlas import orders --version 1.5.0 --target-registry-url https://s3.example/atlas`.

- [ ] **Step 1: Write failing tests** — `should run import service with artifact when import command is invoked`; `should print already imported message when result is not imported`.
- [ ] **Step 2: Run, expect FAIL** — `--testPathPattern='packages/cli/src/cli/cli-service'`
- [ ] **Step 3: Implement** wiring, hint case and help.
- [ ] **Step 4: Run, expect PASS**, then `pnpm --filter @atlas/cli test`.
- [ ] **Step 5: Write docs**
  - `cli.md`: an `## import` section after `## deploy`, with an options table and the full list of `ATLAS_SOURCE_*` / `ATLAS_TARGET_*` variables in the environment variables section.
  - `artifactory.md`: a section "Carry releases between separated networks", covering publish to Artifactory, replication, `import` into each network's S3, `deploy` within S3, previews staying on the development S3, and production import as the gate.
  - `production-deployment.md`: one paragraph after "Use separate artifact and environment registries" contrasting it with import.
  - `errors.md`: `ATLAS_IMPORT_SELECTOR_INVALID`.
- [ ] **Step 6: Full verification** — `pnpm --filter @atlas/cli test`, the repo's typecheck and lint scripts, `graphify update .`.
- [ ] **Step 7: Commit** — `feat(cli): add atlas import command`
