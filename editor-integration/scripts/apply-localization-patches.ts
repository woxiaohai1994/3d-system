import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

type Upgrade = { patch: string; from: Record<string, string> }

type Patch = {
  package: string
  source: string
  patch: string
  upgrade?: Upgrade | Upgrade[]
  files: { path: string; before: string; after: string }[]
}

export function applyLocalizationPatches(root: string, checkOnly = false) {
  const directory = join(root, 'patches/localization')
  const patches = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8')) as Patch[]
  const app = JSON.parse(readFileSync(join(root, 'apps/editor/package.json'), 'utf8')) as {
    dependencies: Record<string, string>
  }
  const pending: Patch[] = []
  // Validate every source before writing any package; never overwrite a local edit or new upstream.
  for (const patch of patches) {
    if (app.dependencies[patch.package] !== patch.source) {
      throw new Error(`Localization patch source changed: ${patch.package}`)
    }
    const states = patch.files.map((file) => {
      const hash = createHash('sha256')
        .update(readFileSync(join(root, 'node_modules', patch.package, file.path)))
        .digest('hex')
      return { hash, file }
    })
    if (states.every(({ hash, file }) => hash === file.after)) continue
    const fresh = states.every(({ hash, file }) => hash === file.before)
    const upgrades = patch.upgrade ? [patch.upgrade].flat() : []
    const previous = upgrades.find((upgrade) =>
      states.every(({ hash, file }) => hash === (upgrade.from[file.path] ?? file.after)),
    )
    if (!fresh && !previous) {
      const unknown = states.find(
        ({ hash, file }) =>
          hash !== file.before &&
          hash !== file.after &&
          !upgrades.some((upgrade) => upgrade.from[file.path] === hash),
      )
      if (unknown)
        throw new Error(`Localization source mismatch: ${patch.package}/${unknown.file.path}`)
      throw new Error(`Partially applied localization patch: ${patch.package}`)
    }
    if (checkOnly) throw new Error(`Localization patch not installed: ${patch.package}`)
    const selected = previous ? { ...patch, patch: previous.patch } : patch
    execFileSync(
      'git',
      [
        '-c',
        'core.autocrlf=false',
        'apply',
        '--check',
        `--directory=node_modules/${patch.package}`,
        join(directory, selected.patch),
      ],
      { cwd: root },
    )
    pending.push(selected)
  }
  for (const patch of pending) {
    execFileSync(
      'git',
      [
        '-c',
        'core.autocrlf=false',
        'apply',
        `--directory=node_modules/${patch.package}`,
        join(directory, patch.patch),
      ],
      { cwd: root },
    )
  }
  for (const patch of patches) {
    for (const file of patch.files) {
      const hash = createHash('sha256')
        .update(readFileSync(join(root, 'node_modules', patch.package, file.path)))
        .digest('hex')
      if (hash !== file.after)
        throw new Error(`Localization patch verification failed: ${patch.package}/${file.path}`)
    }
  }
  return { packages: patches.length, applied: pending.length }
}

if (import.meta.main) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  console.log(JSON.stringify(applyLocalizationPatches(root, process.argv.includes('--check'))))
}
