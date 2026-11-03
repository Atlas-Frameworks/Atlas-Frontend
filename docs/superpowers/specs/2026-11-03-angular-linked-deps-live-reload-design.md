# Angular linked dependency live reload

Date: 2026-11-03
Status: Proposed

## Problem

An Angular App or Host that imports a linked workspace library (pnpm `workspace:*`, Yarn or npm workspaces, `npm link`) does not pick up library edits during `npx atlas dev`. The library watcher rebuilds its output, but the browser keeps loading the old code until the developer restarts `atlas dev`.

Native Federation shares the library as its own bundle. Two things keep that bundle stale:

1. The library is external to the Angular build, so a library edit never starts a rebuild.
2. When a rebuild does run, Native Federation only rebundles a shared package if a changed file inside that package is in its list of changed files. Its file watcher never sees files of a linked library, because they live outside the project folder.

Atlas generates Angular 20 and 21 projects with `@angular-architects/native-federation-v4`:

- 21.2.13 and later fix both gaps upstream with the `watchLinkedDeps` builder option. It is off by default.
- 20.4.3, the latest Angular 20 release, has neither fix. Its Native Federation core (4.x) already rebundles a changed linked package when the changed file is reported to it, so only the two gaps above need closing.

## Decision

`atlas dev` makes linked library edits reload the page for Angular projects on `@angular-architects/native-federation-v4`, with no developer setup and no project file changes:

- When the installed builder supports `watchLinkedDeps`, `atlas dev` turns it on.
- Otherwise `atlas dev` runs its own linked library watcher, which closes both gaps for Native Federation.

Everything lives in the CLI development session. The federation config and the SDK do not change.

## Behavior

### Choosing the mode

When the project framework is Angular, `atlas dev` reads the builder of the `serve` target in the project's `angular.json`, or the executor of the `serve` target in the project's `project.json` in an Nx workspace. It resolves that builder package from the project root.

- **Upstream mode:** the builder's `schema.json` declares `watchLinkedDeps`. `atlas dev` adds `--watch-linked-deps` to the framework dev server arguments.
- **Atlas mode:** the builder package is `@angular-architects/native-federation-v4` and its schema does not declare `watchLinkedDeps`. `atlas dev` starts the linked library watcher described below.
- **Neither:** anything else, for example the older `@angular-architects/native-federation` package. Behavior is unchanged.

React projects are out of scope. The Vite dev server already serves linked packages as source.

### Linked libraries

A dependency in the project's `package.json` `dependencies` is linked when its installed directory is a symbolic link. The installed directory is the one Node resolves from the project root: the project's own `node_modules` or the `node_modules` of an ancestor directory, as with npm and Yarn workspaces and pnpm `node-linker=hoisted`. A dependency is linked only when that symbolic link's real path is outside any `node_modules` directory. This is the same rule Native Federation uses.

### Linked library watcher (Atlas mode)

For each linked library, Atlas watches the library's real directory with recursive `fs.watch`. It ignores paths that contain a `node_modules` segment, and debounces bursts of changes by 100 ms. After a burst, for each library with a changed file that still exists:

1. **Report the change.** Atlas replaces the symbolic link `.atlas/linked-changes/<library>` in the project with a new one that points at the changed file. `<library>` is the package name with `/` replaced by `__`. Native Federation already watches the project folder recursively. It sees the new link, resolves it to the library file, and marks the library's shared bundle for rebundling.
2. **Start a rebuild.** Atlas sets the modification time of the project's `src/main.ts` to the current time. The file content does not change. Angular rebuilds incrementally, Native Federation rebundles the library's shared bundle, and the existing build notification reloads the page.

`.atlas/` is already ignored by the `.gitignore` Atlas generates, so `git status` stays clean. Atlas removes `.atlas/linked-changes` when the development session ends.

### Failure handling

- `src/main.ts` does not exist: Atlas prints one warning that names the project and does not start the watcher.
- A library directory cannot be watched: Atlas prints one warning that names the library and keeps watching the others.
- The link cannot be written or the modification time cannot be set: Atlas prints one warning per session and keeps watching.

In each case, edits to the affected library need an `atlas dev` restart, as they do today.

### Generators

For Angular 21, the generated `@angular-architects/native-federation-v4` range becomes `^21.2.13`, so new Angular 21 projects get upstream mode. Angular 20 keeps `^20.0.0` and gets Atlas mode.

### Host and App

A Host and an App each run their own `atlas dev` session and their own watcher. The library stays shared through Native Federation, so the browser keeps a single instance of it.

## Documentation

- `docs/guides/workspaces-and-ci.md`, "Developing local packages": under `atlas dev`, Angular projects on `@angular-architects/native-federation-v4` reload linked library edits without a restart. Keep the library watcher running. Projects on the older `@angular-architects/native-federation` package still need a restart.
- `docs/guides/local-development.md`, "Edit a local library": the same statement in short, linking to the section above.
- `docs/guides/angular/troubleshooting.md`, "a local workspace library does not update": the automatic reload, the cases that still need a restart and their warnings, that a plain `ng serve` does not reload linked libraries, and that Atlas writes `.atlas/linked-changes` while `atlas dev` runs.

## Testing

- CLI specs next to the new development unit, with real temporary directories and no file system mocks:
  - mode selection for a builder schema with `watchLinkedDeps` (upstream mode), a `@angular-architects/native-federation-v4` schema without it (Atlas mode), and another builder package (neither),
  - a dependency linked to a directory outside `node_modules` is detected, and a dependency inside `node_modules` is not,
  - a change in a linked library replaces `.atlas/linked-changes/<library>` with a link to the changed file and updates the modification time of `src/main.ts` once per debounce window,
  - a missing `src/main.ts` warns once and starts no watcher,
  - ending the session removes `.atlas/linked-changes`.
- A CLI spec: upstream mode adds `--watch-linked-deps` to the framework server arguments.
- A generator spec: Angular 21 projects get `@angular-architects/native-federation-v4` `^21.2.13`.
- A manual check with a generated Angular 20 App and a generated Angular 21 App, each linked to a workspace library: edit the built library output, confirm the page reloads with the change, run a second edit, and confirm `git status` is clean.
