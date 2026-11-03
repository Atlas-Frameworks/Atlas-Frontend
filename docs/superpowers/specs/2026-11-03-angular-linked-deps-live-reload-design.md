# Angular linked dependency live reload

Date: 2026-11-03
Status: Proposed

## Problem

An Angular App or Host that imports a linked workspace library (pnpm `workspace:*`, Yarn or npm workspaces, `npm link`) does not pick up library edits during `npx atlas dev`. The library watcher rebuilds its output, but the browser keeps loading the old code until the developer restarts `atlas dev`.

The cause is in `@angular-architects/native-federation` 20.x and 21.x:

1. `shareAll` shares every dependency in `package.json`, including the linked library. Native Federation bundles each shared package once, when the dev server starts.
2. Native Federation marks shared packages as externals in the Angular build. The Angular watcher only watches files in its own build graph, so a library edit never starts a rebuild.
3. When a rebuild does run, for example after an edit under `src/`, Native Federation passes `skipShared: true` and does not rebundle shared packages.

Native Federation 22.0.6 fixes this upstream with a linked-package watcher, opt-in through `watchLinkedDeps` from 22.1. It requires Angular 22. Atlas supports Angular 19 to 22, and projects on 20 or 21 cannot upgrade yet.

## Decision

During `npx atlas dev`, Atlas shares linked libraries through Native Federation shared mappings instead of shared packages, and starts an Angular rebuild when a linked library's output changes. Native Federation bundles shared mappings together with the exposed modules on every rebuild, so the rebuilt library reaches the browser through the existing build notification and page reload.

The developer configures nothing. No project file changes, and `git status` stays clean.

This applies to Angular projects on every supported Native Federation version. On Native Federation 22, `watchLinkedDeps` would also solve it; Atlas keeps one behavior across versions instead of branching on the version.

## Behavior

### Gate

`atlas dev` sets `ATLAS_DEV_LINKED_DEPENDENCIES=1` in the environment of the Angular dev server it starts. `createAngularFederationConfig` reads the flag. Without it, the federation config is exactly what it is today. Production builds, `atlas publish`, and a plain `ng serve` are unaffected.

React projects are out of scope. The Vite dev server already serves linked packages as source.

### Detection

After `withNativeFederation(...)` returns its normalized config, Atlas checks each key of `shared`. A key is linked when its package resolves from the project root to a real path outside any `node_modules` directory. Subpath keys, such as `@atlas/sdk/host`, are checked and handled one by one.

### Swap

For each linked key, Atlas:

1. Removes the key from `shared`.
2. Adds `{ key, path }` to `sharedMappings`. `path` is the resolved entry file through the project's `node_modules` symlink, not the real path. Native Federation skips paths that contain `/node_modules/` when it writes `tsconfig.federation.json`, so the checked-in file does not change.

A linked key stays in `shared`, unchanged, when:

- its entry file cannot be resolved,
- its name contains a dot, which Native Federation rejects for mappings, or
- its entry file is CommonJS.

In each case Atlas prints one warning that names the package and says that edits to it need an `atlas dev` restart.

### Rebuild trigger

Atlas starts one watcher per process, because Native Federation can load the federation config more than once. The watcher uses recursive `fs.watch` on the real path of each linked package directory, debounced by 100 ms. On a change it updates the modification time of the Angular `browser` entry of the project, read from `angular.json`, with `src/main.ts` as the fallback. It uses `utimes` and does not change the file content.

Angular rebuilds incrementally, Native Federation rebundles the mappings with the exposed modules, and the existing Native Federation build notification reloads the page.

If the watcher fails to start or errors later, Atlas prints one warning and stops watching. Library edits then need an `atlas dev` restart, as they do today.

### Host and App

A Host and an App apply the same swap to the libraries they link. When both run locally, the browser must load a single instance of a library they share. This is verified with `demo-angular-host` and `orders-angular` during implementation. If the shared mappings break the single instance, the design returns to review before release.

## Documentation

- `docs/guides/workspaces-and-ci.md`, "Developing local packages": under `atlas dev`, Angular projects reload linked library edits without a restart. Keep the library watcher running. List the cases that still need a restart (dots in the package name, CommonJS entries, a failed watcher).
- `docs/guides/local-development.md`, "Edit a local library": the same statement in short, linking to the section above.
- `docs/guides/angular/troubleshooting.md`, "a local workspace library does not update": explain the automatic reload, the restart cases and their warning, and that a plain `ng serve` does not reload linked libraries.

## Testing

- Specs next to the new SDK unit, with real temporary directories and no file system mocks:
  - a linked package moves from `shared` to `sharedMappings` with its `node_modules` entry path,
  - a package that is not linked stays in `shared`,
  - without the flag, the config is unchanged,
  - a package name with a dot and a CommonJS entry stay in `shared` and warn once,
  - a change under a linked package directory updates the modification time of the Angular entry once per debounce window.
- A CLI spec: `atlas dev` sets the flag for Angular projects only.
- A manual check with `demo-angular-host` and `orders-angular`: edit the built `@atlas/schema` output, confirm the page reloads with the change, confirm one library instance in the browser, and confirm `git status` is clean.
