// Orca Team: checks what gh asks GitHub's GraphQL for. The question is written anew from its checked parts, so
// GitHub reads exactly what was read here.
import {
  buildSchema,
  getArgumentValues,
  getVariableValues,
  isInputObjectType,
  isListType,
  isNonNullType,
  isScalarType,
  Kind,
  OverlappingFieldsCanBeMergedRule,
  parse,
  print,
  specifiedRules,
  TypeInfo,
  validate,
  visit,
  visitWithTypeInfo,
  type DocumentNode,
  type GraphQLInputType,
  type GraphQLSchema
} from 'graphql'
import { checkBranches } from './github-fork-branches'
import { GITHUB_CHANGES } from './github-graphql-changes'
import { GITHUB_READS } from './github-graphql-schema'
import { isRepositoryName } from './github-repository'
import { searchedRepository } from './github-search-scope'
import { decide, WHERE, type Linked, type Refusal } from './go-between-rules'

export type LinkedById = Linked & { repoId: number }

export type GraphqlProject = {
  linkFor: (repository: string) => Promise<LinkedById | undefined>
  linkOf: (repoId: number) => Promise<LinkedById | undefined>
  /** GitHub's number of the repository each id belongs to; undefined for one that belongs to none. */
  repositoriesOf: (ids: string[]) => Promise<(number | undefined)[]>
}

export type GraphqlCall = {
  query: string
  variables: Record<string, unknown>
  /** What it changes: GitHub's names for it. */
  changes: string[]
  repositories: string[]
}

/** gh asks for these with every issue, though they can be of repositories the project isn't linked to. gh
 *  shows an issue without them; refusing them would refuse the issue. */
const LEFT_OUT = new Set(['Issue.parent', 'Issue.subIssues', 'Issue.blockedBy', 'Issue.blocking'])

/** These name people and kinds of issues, which belong to no repository. */
const OF_NO_REPOSITORY = /^(?:assignee|actor|user|bot|team|issueType)Ids?$/

const NOT_OF_LINKED = `This names something on GitHub that is not in a repository linked to this project. Link its repository under ${WHERE}.`
const ONE_REPOSITORY =
  'A search from a chat has to name one repository linked to this project, as repo:owner/name, and no other place to look in.'
const MAX_TOKENS = 10_000
const MAX_IDS = 100

// Its cost grows with the square of the question, and GitHub checks the same.
const RULES = specifiedRules.filter((rule) => rule !== OverlappingFieldsCanBeMergedRule)

let built: GraphQLSchema | undefined
const allowed = (): GraphQLSchema => (built ??= buildSchema(GITHUB_READS + GITHUB_CHANGES))

export async function checkGraphql(
  asked: unknown,
  project: GraphqlProject
): Promise<GraphqlCall | Refusal> {
  const read = readQuestion(asked)
  if ('refuse' in read) {
    return read
  }
  const { document, variables, changes, names, searches, ids, heads } = read
  const links = new Map<number, LinkedById>()
  const linkOfId = new Map<string, LinkedById>()
  for (const search of searches) {
    const name = searchedRepository(search)
    if (name === undefined) {
      return { refuse: ONE_REPOSITORY }
    }
    names.add(name)
  }
  for (const name of names) {
    const link = isRepositoryName(name) ? await project.linkFor(name) : undefined
    if (!link) {
      // Even a public one: GitHub answers nothing here without someone's account.
      return {
        refuse: `${name} is not linked to this project, so gh can't open it here. Link it under ${WHERE}.`
      }
    }
    links.set(link.repoId, link)
  }
  if (ids.size > MAX_IDS) {
    return { refuse: `One call can name at most ${MAX_IDS} things on GitHub.` }
  }
  const allIds = [...ids]
  const found = allIds.length > 0 ? await project.repositoriesOf(allIds) : []
  for (const [at, repoId] of found.entries()) {
    const link = repoId === undefined ? undefined : await project.linkOf(repoId)
    if (!link) {
      return { refuse: NOT_OF_LINKED }
    }
    const decision = decide({ repository: link.fullName, writes: changes.length > 0 }, link)
    if ('refuse' in decision) {
      return decision
    }
    links.set(link.repoId, link)
    linkOfId.set(allIds[at] ?? '', link)
  }
  for (const { branch, id } of heads) {
    const repository = linkOfId.get(id)?.fullName ?? ''
    const wrong = await checkBranches([branch], repository, project.linkFor)
    if (wrong) {
      return wrong
    }
  }
  if (changes.length > 0 && ids.size === 0) {
    return { refuse: NOT_OF_LINKED }
  }
  const repositories = [...links.values()].map(({ fullName }) => fullName)
  return { query: print(document), variables, changes, repositories }
}

type Question = {
  document: DocumentNode
  variables: Record<string, unknown>
  changes: string[]
  /** The repositories it names. */
  names: Set<string>
  searches: string[]
  ids: Set<string>
  /** Branches to be merged, each with the id of the repository it should be in. */
  heads: { branch: string; id: string }[]
}

function readQuestion(asked: unknown): Question | Refusal {
  const { query, variables: given } = isRecord(asked) ? asked : {}
  if (typeof query !== 'string') {
    return refused('it holds no query.')
  }
  let document: DocumentNode
  try {
    document = withoutLeftOut(parse(query, { maxTokens: MAX_TOKENS, noLocation: true }))
  } catch (error) {
    return refused(error instanceof Error ? error.message : 'it can not be read.')
  }
  const operations = document.definitions.filter(({ kind }) => kind === Kind.OPERATION_DEFINITION)
  const [operation] = operations
  if (operations.length !== 1 || operation?.kind !== Kind.OPERATION_DEFINITION) {
    return refused('it has to ask one thing at a time.')
  }
  const [wrong] = validate(allowed(), document, RULES, { maxErrors: 1 })
  if (wrong) {
    return refused(wrong.message)
  }
  const { coerced, errors } = getVariableValues(
    allowed(),
    operation.variableDefinitions ?? [],
    isRecord(given) ? given : {},
    { maxErrors: 1 }
  )
  if (!coerced) {
    return refused(errors?.[0]?.message ?? 'its variables can not be read.')
  }
  return { document, variables: coerced, ...namedIn(document, coerced) }
}

/** What a checked question names, wherever in it: with an alias, in a fragment, under `@skip`. */
function namedIn(
  document: DocumentNode,
  variables: Record<string, unknown>
): Omit<Question, 'document' | 'variables'> {
  const named = {
    changes: new Array<string>(),
    names: new Set<string>(),
    searches: new Array<string>(),
    ids: new Set<string>(),
    heads: new Array<{ branch: string; id: string }>()
  }
  const types = new TypeInfo(allowed())
  visit(
    document,
    visitWithTypeInfo(types, {
      Field(node) {
        const field = types.getFieldDef()
        const parent = types.getParentType()?.name
        if (!field) {
          return
        }
        const values = getArgumentValues(field, node, variables)
        if (parent === 'Mutation') {
          named.changes.push(field.name)
        }
        if (parent === 'Mutation' && isRecord(values.input) && 'headRefName' in values.input) {
          const { headRefName, headRepositoryId, repositoryId } = values.input
          named.heads.push({
            branch: String(headRefName),
            id: String(headRepositoryId ?? repositoryId)
          })
        }
        if (parent === 'Query' && field.name === 'repository') {
          named.names.add(`${String(values.owner)}/${String(values.name)}`)
        }
        if (parent === 'Query' && field.name === 'search') {
          named.searches.push(String(values.query))
        }
        for (const { name, type } of field.args) {
          addIds(type, values[name], name, named.ids)
        }
      }
    })
  )
  return named
}

function addIds(type: GraphQLInputType, value: unknown, name: string, ids: Set<string>): void {
  if (value === undefined || value === null || OF_NO_REPOSITORY.test(name)) {
    return
  }
  if (isNonNullType(type)) {
    addIds(type.ofType, value, name, ids)
  } else if (isListType(type)) {
    for (const one of Array.isArray(value) ? value : [value]) {
      addIds(type.ofType, one, name, ids)
    }
  } else if (isInputObjectType(type) && isRecord(value)) {
    for (const field of Object.values(type.getFields())) {
      addIds(field.type, value[field.name], field.name, ids)
    }
  } else if (isScalarType(type) && type.name === 'ID') {
    ids.add(String(value))
  }
}

function withoutLeftOut(document: DocumentNode): DocumentNode {
  const types = new TypeInfo(allowed())
  return visit(
    document,
    visitWithTypeInfo(types, {
      Field: (node) =>
        LEFT_OUT.has(`${types.getParentType()?.name}.${node.name.value}`) ? null : undefined,
      SelectionSet: {
        leave: (node) =>
          node.selections.length > 0
            ? undefined
            : {
                ...node,
                selections: [{ kind: Kind.FIELD, name: { kind: Kind.NAME, value: '__typename' } }]
              }
      }
    })
  )
}

const refused = (why: string): Refusal => ({
  refuse: `A project's chats can't ask GitHub for this: ${why.replaceAll('LinkedRepository', 'Repository')}`
})

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
