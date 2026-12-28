import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { parse } from 'yaml'

const ROOT = resolve(import.meta.dirname, '../../..')
const WORKFLOWS = '.github/workflows'
const readYaml = (file) => parse(readFileSync(join(ROOT, file), 'utf8'))
const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const PNPM_COMMANDS = ['install', 'exec', 'rebuild', 'store']
const REPOSITORY_FILE =
  /(?<![\w./$}-])(?:\.github|config|tests|src|docs)\/[\w./-]+\.(?:mjs|cjs|js|ts|sh|json|yaml)\b/g

/** Everything one of our workflows takes from the rest of the repository, as [what, is it there]. */
function takenFromTheRepository(file) {
  const taken = []
  const workflow = readYaml(file)
  const jobs = Object.values(workflow.jobs)
  const called = jobs.flatMap(({ uses }) => (uses?.startsWith('./') ? [uses.slice(2)] : []))
  const uploads = [file, ...called.filter((name) => existsSync(join(ROOT, name)))]
    .flatMap((name) => Object.values(readYaml(name).jobs))
    .flatMap(({ steps = [], strategy }) =>
      steps
        .filter(({ uses }) => uses?.startsWith('actions/upload-artifact@'))
        .flatMap((step) => {
          const matrix = strategy?.matrix?.include ?? [{}]
          return matrix.map((row) =>
            step.with.name.replace(/\$\{\{ matrix\.(\w+) \}\}/g, (_, key) => row[key])
          )
        })
    )

  for (const part of [...jobs, ...jobs.flatMap(({ steps = [] }) => steps)]) {
    const settings = part.with ?? {}
    if (part.uses?.startsWith('./')) {
      const name = part.uses.slice(2)
      const definition = name.endsWith('.yml') ? name : `${name}/action.yml`
      const there = existsSync(join(ROOT, definition))
      taken.push([`${definition}`, there])
      const { on, inputs } = there ? readYaml(definition) : {}
      const known = on ? on.workflow_call?.inputs : inputs
      for (const input of Object.keys(settings)) {
        taken.push([`the setting "${input}" of ${name}`, input in (known ?? {})])
      }
    }
    if (part.uses?.startsWith('actions/download-artifact@') && settings.name) {
      taken.push([`the uploaded files "${settings.name}"`, uploads.includes(settings.name)])
    }
    for (const [setting, value] of Object.entries(settings)) {
      if (setting.endsWith('-version-file') || setting === 'sparse-checkout') {
        taken.push([value, existsSync(join(ROOT, value))])
      }
    }
    for (const [path] of (part.run ?? '').matchAll(REPOSITORY_FILE)) {
      taken.push([path, existsSync(join(ROOT, path))])
    }
    for (const [, script] of (part.run ?? '').matchAll(/\bpnpm (?:run )?([a-z][\w:-]+)/g)) {
      if (!PNPM_COMMANDS.includes(script)) {
        taken.push([`the script "${script}" in package.json`, script in scripts])
      }
    }
  }
  return taken
}

// Our release and our checks are built from upstream's actions, scripts and package commands. GitHub reads
// these files only when they run, so a renamed one is found out on the day of a release.
it("finds everything that this fork's own workflows take from the repository", () => {
  const ours = readdirSync(join(ROOT, WORKFLOWS)).filter((name) => name.startsWith('orca-team-'))
  // GitHub takes these from the pull request itself, so one that a sync drops is just not there: nothing is red.
  expect(ours.toSorted()).toEqual([
    'orca-team-e2e.yml',
    'orca-team-mac-build.yml',
    'orca-team-sync-check.yml',
    'orca-team-upstream-sync.yml'
  ])
  for (const check of ['orca-team-e2e.yml', 'orca-team-sync-check.yml']) {
    expect(readYaml(join(WORKFLOWS, check)).on, check).toHaveProperty('pull_request')
  }
  const taken = ours.flatMap((name) =>
    takenFromTheRepository(`${WORKFLOWS}/${name}`).map(([what, there]) => ({ name, what, there }))
  )
  expect(taken.length).toBeGreaterThan(20)
  expect(taken.filter(({ there }) => !there)).toEqual([])
})
