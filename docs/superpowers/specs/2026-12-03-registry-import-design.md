# Registry import design

Date: 2026-12-03

## Intent

The company runs two fully separated networks. The development network builds the system and runs the integration environment. The production network can receive build output only through Artifactory: a repository path in the development Artifactory is replicated automatically to the production Artifactory. Nothing else crosses between the networks.

Each network has its own S3 server, and browsers in each network load Atlas Host and App files from that S3 server. Hosts and Columbus must not rely on Artifactory, because production cannot count on browsers reaching it. The development Artifactory does allow anonymous reads, which `publish` already relies on: after uploading with the token, it checks delivery by downloading from `--registry-url` without a token. So `publish` to Artifactory works today without changes. `import` reads its source through the token-authenticated storage API, so it does not need anonymous read on either Artifactory.

The team wants:

- the same Atlas process in both networks, as close to identical as possible;
- to try older versions and new, not yet deployed versions on a live Host through Columbus overrides, in both networks;
- a gate in production: a release that reached the production Artifactory does nothing until someone chooses to bring it in.

Today `deploy` with `--source-registry-url` and `--target-registry-url` writes only environment state and never copies files, so a Host on S3 cannot load a release that lives only in Artifactory. Columbus lists versions from `registry.json` under `artifactRegistryUrl`, so it also cannot offer versions that are not on S3.

The separated-network setup is the motivating case, not the only one. `import` is a general, opt-in command for copying a release between any two registries. Teams that publish and deploy within one registry, or that use separate artifact and environment registries, keep working exactly as they do today.

## Goals

- Keep every existing Atlas flow unchanged. `import` is purely additive.
- Add an `atlas import` command that copies one published release of one App or Host from a source registry to a target registry and registers it in the target `registry.json`.
- After an import, the target registry serves the release on its own: Hosts can deploy it with the unchanged `deploy` command, and Columbus can override to it with no Columbus change.
- Use the same commands in both networks:
  1. Development only: `atlas publish` writes the release to Artifactory.
  2. `atlas import` copies it from that network's Artifactory into that network's S3. Development imports every release right after publishing. Production imports only the releases someone chooses.
  3. Columbus can override to any imported version.
  4. `atlas deploy --registry-url <s3>` makes a version live when someone chooses.
- Read the source with credentials, so a private Artifactory works as the source.

## Non-goals

- No change to `deploy`. Its existing `--source-registry-url` / `--target-registry-url` mode stays as it is.
- No change to Columbus, the runtime, or the bootstrap loader. Each network's Host uses its S3 root as `artifactRegistryUrl` and omits `environmentRegistryUrl`.
- No import of PR previews. Previews stay on the development S3 and are published there directly, as today. They must never be written to Artifactory, because everything in the replicated path reaches production.
- No bulk sync ("import everything missing"). Development runs `import` right after each `publish`; production imports chosen versions.
- No new pipeline scripts or CI changes in this repository.

## Anti-goals

- Any change in behavior, flags, environment variables, defaults, error messages or storage layout for existing commands (`publish`, `deploy`, `remove-preview`, `prune-previews`, `dev`) or for the runtime, bootstrap and Columbus. Their existing tests must pass unchanged. Shared code may be moved or extracted, but only in ways that keep current behavior.
- Making the separated-network flow the default or required. Documentation presents it as one optional pattern.
- A release whose bytes differ from the source manifest must never become visible in the target. Every copied file is checked against the digest and size the manifest records.
- An import must never change an existing release in the target. Releases are immutable.
- A release that exists in the production Artifactory but was not imported must have no effect in production.

## Constraints

- Releases are immutable. Files are written create-only. The existing `createImmutable` path in `publication-files.ts` already accepts an object that already exists with identical content, which makes a retried import safe.
- `registry.json` writes go through the existing publication lease (`withPublicationLease`) on the target storage and the existing `writeRegistry` version-token check.
- Artifactory has no atomic conditional write. When Artifactory is the target, the existing Jenkins lock rules apply. In the chosen flow, Artifactory is only ever a source for `import`, so the import itself needs no Artifactory lock.
- Storage settings today come from one set of flags and environment variables shared by S3 and Artifactory (for example `ATLAS_STORAGE_API_URL` and `ATLAS_STORAGE_KEY_PREFIX`). Import needs a source and a target configured at the same time, so the source needs its own settings.
- Registry URLs follow the existing rules: HTTPS except loopback, no credentials, no query, no hash.

## Approaches considered

**A. Publish to Artifactory; import in both networks (chosen).** Development publishes to Artifactory and imports into development S3. Replication carries the release to the production Artifactory, and production imports chosen releases into production S3. Both networks run the same commands. Production `import` is the gate. Cost: every published release takes space in the production Artifactory, and previews need their own path to the development S3.

**B. Keep development unchanged; import is the hand-off.** Development publishes to development S3 as today and imports chosen releases into Artifactory. Production imports from Artifactory into production S3. Development needs no change, and the gate sits in development. Rejected because the two networks would run different flows, and the team wants them identical. Production import is an equally good gate.

**C. Make cross-registry `deploy` copy files.** Rejected: deploy and making a version available would always happen together, so Columbus could not offer versions that were never deployed.

## Decided design

### Command

```sh
npx atlas import <artifact> --version <selector> [options]
```

- `artifact`: stable ID of the App or Host, or its package or unique display name, resolved against the source `registry.json` exactly as `deploy` resolves it (`resolveRegistryArtifact`).
- `--version <selector>`: an exact published release or `latest` in the source registry. Previews are not accepted.
- Both sides are named explicitly with `SOURCE` and `TARGET`, matching the existing `deploy` flags `--source-registry-url` / `--target-registry-url` and `ATLAS_SOURCE_REGISTRY_URL` / `ATLAS_TARGET_REGISTRY_URL`. Import does not read the unprefixed storage settings, so no setting is ambiguous.
- Target options: `--target-registry-url` (`ATLAS_TARGET_REGISTRY_URL`, the public root used for delivery checks), `--target-storage <s3|artifactory>` (`ATLAS_TARGET_STORAGE`), and target-prefixed copies of the storage settings. `--registry-config` (`atlas.registry.ts`) and `--parallel-uploads` mean the same as for `publish`.
- Source options: `--source-storage <s3|artifactory>` (`ATLAS_SOURCE_STORAGE`) and source-prefixed copies of the storage settings. The source is read-only.
- `--dry-run`: resolve and validate the source release and the target state without writing, matching `deploy`.

### What import does

1. Read the source `registry.json` from the source storage, and resolve the artifact and release descriptor.
2. Read the release manifest from the source storage. Check its bytes against the descriptor's digest and size, and validate it with `assertPublishedArtifactManifest`.
3. Read the target `registry.json`.
   - The release is already registered with the same descriptor digest: report "already imported" and stop successfully, writing nothing.
   - The release is registered with a different digest: fail, and change nothing.
4. Read every file the manifest lists from the source. Check each file's digest and size against the manifest.
5. Inside the target publication lease, upload the payload files and then the manifest to the same paths they have in the source, using `uploadAndVerify`. Then add the release to the target registry with `publishArtifact` and write it with `writeRegistry`.
6. Verify public delivery of the target exactly as `publish` does for a release: the immutable files, then `registry.json`, and run the `invalidate` hook from `atlas.registry.ts` when set.

Retries use `withExponentialRetry`, as `publish` and `deploy` do.

### Result in each network

- The S3 bucket is a complete registry: release files, `registry.json`, and environment state.
- A Host's `atlas.runtime.json` sets `artifactRegistryUrl` to the S3 root and omits `environmentRegistryUrl`.
- Columbus lists and overrides every imported version, deployed or not.
- `deploy` runs with `--registry-url <s3 root>` as today.

### Documentation

- `docs/reference/cli.md`: new `import` section and its environment variables.
- `docs/deploy/artifactory.md`: a section on carrying releases between separated networks with publish, replication, import and deploy, including that previews stay on the development S3.
- `docs/deploy/production-deployment.md`: mention import next to the separate-registries section.
- `docs/reference/errors.md`: any new error codes.

## Calls made by Claude (open to correction)

- **Storage settings (decided with the user):** every storage setting import reads carries a `SOURCE` or `TARGET` prefix that mirrors the existing name. Examples: `ATLAS_SOURCE_STORAGE_API_URL`, `ATLAS_SOURCE_ARTIFACTORY_REPOSITORY`, `ATLAS_SOURCE_ARTIFACTORY_ACCESS_TOKEN`, `ATLAS_TARGET_S3_BUCKET`, `ATLAS_TARGET_STORAGE_ACCESS_KEY_ID`, and the matching `--source-*` / `--target-*` flags. Both providers are supported on both sides, because the existing factories already build both. The source storage is read-only: no lock, no public URL, no delivery checks. The `atlas.registry.ts` `storage` setting, when present, still overrides the target storage, as it does for `publish`.
- **One release per command.** No bulk sync, because development imports right after each publish and production imports chosen versions.
- **Releases only.** A preview selector is rejected with a clear error.
- **`--dry-run`** is included to match `deploy`.
- **No `--expected-registry-revision`** on import. The lease and the `registry.json` version token already protect the target.
- **`latest` in the target means the last imported release.** Import reuses `publishArtifact` as it is, which mirrors `publish`, where `latest` is the last published release. A team that imports an older release in production moves `latest` to that release, the same way publishing a hotfix of an older line does today.
- **No migration step.** Atlas has no production consumers yet, so releases already on the development S3 are not copied into Artifactory. New releases follow the new flow. If a version already exists in a target with a different digest, import fails, as designed.
- **`atlas.registry.ts` describes the target only**, as it does for `publish` and `deploy`. A team whose config file sets `storage` uses a separate file per registry and passes `--registry-config` to each command. Import never takes its source from the config file.
- **The read-only source does not need a public URL.** Shared Artifactory client code may relax the `publicUrl` requirement for read-only use, as long as every existing caller behaves the same.

## Left to the builder

- Module layout inside `packages/cli` (for example an `import` folder beside `deployment` and `publication`), and how much of the source-reading code in `deployment/registry-access` to share or move.
- How the source storage reuses `selectStorageFromEnvironment` and `readArtifactoryOptionsFromEnvironment` with source-prefixed names.
- Whether file bytes are streamed or buffered while copying, within the existing `maxBufferedBytes` limits.
- Progress messages, error codes and wording, following the existing `publish` and `deploy` style.
- Tests, following the colocated spec and driver conventions.
