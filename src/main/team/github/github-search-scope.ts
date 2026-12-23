// Orca Team: which one repository a GitHub search stays in. A person's account can see others, so a search that
// might reach one is not made with it.
import { isRepositoryName } from './github-repository'

const SCOPE = /(?:^|[^\w])(?:repo|org|user|owner|enterprise)\s*:/gi

/** Undefined unless the search surely finds nothing outside one repository. Words in brackets or quotes may
 *  say anything but where to look: gh puts a person's own there. */
export function searchedRepository(query: string): string | undefined {
  // Odd spaces and escapes could be read in another way by GitHub.
  if (/[^\S ]|\\/.test(query)) {
    return undefined
  }
  const unquoted = query.replaceAll(/"[^"]*"/g, ' _ ')
  const outer = outsideBrackets(unquoted)
  if (unquoted.includes('"') || outer === undefined || unquoted.match(SCOPE)?.length !== 1) {
    return undefined
  }
  const words = outer.split(' ')
  const name = words.find((word) => /^repo:/i.test(word))?.slice('repo:'.length)
  const canWiden = words.some((word) => /^(?:or|not)$/i.test(word) || word.includes('|'))
  return name !== undefined && !canWiden && isRepositoryName(name) ? name : undefined
}

function outsideBrackets(text: string): string | undefined {
  let depth = 0
  let outer = ''
  for (const char of text) {
    if (char === '(' || char === ')') {
      depth += char === '(' ? 1 : -1
      outer += ' '
    } else if (depth === 0) {
      outer += char
    }
    if (depth < 0) {
      return undefined
    }
  }
  return depth === 0 ? outer : undefined
}
