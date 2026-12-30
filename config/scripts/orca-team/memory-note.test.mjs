import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const note = readFileSync(
  resolve(import.meta.dirname, '../../docker/orca-team/memory-note.sh'),
  'utf8'
)

// The kernel's counters are only there in a Linux container, so a file stands in for them.
describe.skipIf(process.platform === 'win32')('orca-team memory note', () => {
  let folder
  let events
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'memory-note-'))
    events = join(folder, 'memory.events')
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  /** What a terminal shows: each step runs, then the prompt that follows it. */
  function terminal(profile, ...steps) {
    const setup = `exec 2>&1\n${profile}\n${note.replaceAll('/sys/fs/cgroup/memory.events', events)}`
    const script = [setup, ...steps, ''].join('\neval "$PROMPT_COMMAND"\n')
    return execFileSync('bash', ['--noprofile', '--norc', '-c', script], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH }
    })
  }
  const killed = (count) => `printf 'oom 9\\noom_kill ${count}\\noom_group_kill 0\\n' >"${events}"`
  const NOTE = /ran out of memory/g

  it('says once that a program was ended for lack of memory', () => {
    writeFileSync(events, 'oom 1\noom_kill 4\noom_group_kill 0\n')
    const shown = terminal('', 'echo quiet', killed(5), 'echo later')
    expect(shown.match(NOTE)).toHaveLength(1)
    expect(shown.search(NOTE)).toBeGreaterThan(shown.indexOf('quiet'))
    expect(shown.search(NOTE)).toBeLessThan(shown.indexOf('later'))
  })

  it('keeps the exit status and the prompt command that were there', () => {
    writeFileSync(events, 'oom_kill 4\n')
    expect(terminal(`PROMPT_COMMAND='echo "own saw $?"'`, '(exit 7)')).toBe(
      'own saw 0\nown saw 7\n'
    )
  })

  it('stays silent where the counters are missing', () => {
    expect(terminal('', 'true')).toBe('')
  })
})
