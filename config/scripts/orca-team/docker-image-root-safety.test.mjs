import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (name) =>
  readFileSync(resolve(import.meta.dirname, '../../docker/orca-team', name), 'utf8')

// With the firewall on, root runs the health check and the start of the entrypoint. Members can write
// to /home/orca, so root must never look there for a program or a settings file.
describe('orca-team image', () => {
  it('gives root no program folder that members can write to', () => {
    const env = read('Dockerfile').match(/^ENV [\s\S]*?[^\\]\n/m)[0]
    const path = env.match(/^\s+PATH=(\S+)/m)[1]
    expect(path).not.toMatch(/\/(home|data|workspaces|tmp)\b/)
    expect(env).not.toMatch(/\bHOME=/)
  })

  it('runs the health check by full path, without a curl settings file', () => {
    expect(read('Dockerfile')).toContain('CMD ["/usr/bin/curl", "-q",')
  })

  it('sets a system path before the entrypoint runs anything as root', () => {
    for (const name of ['entrypoint.sh', 'firewall.sh']) {
      const path = read(name).search(/^(export )?PATH=\/usr\/sbin:\/usr\/bin:\/sbin:\/bin$/m)
      expect(path).toBeGreaterThan(0)
      expect(path).toBeLessThan(read(name).search(/\bid -u\b|\bnft -f\b/))
    }
  })
})
