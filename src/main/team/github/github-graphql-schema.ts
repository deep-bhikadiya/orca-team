// Orca Team: the part of GitHub's GraphQL that a project's chats may use. Whatever is missing here is refused:
// from almost any object of GitHub, fields lead on to everything else its reader can see.

/** What an answer holds needs no exact type, so plain values are `Any`; what is sent has GitHub's own. Every
 *  argument of type `ID` is looked up, so none may hide in a type that is only a scalar here. */
export const GITHUB_READS = `
scalar Any scalar GitObjectID scalar OrderDirection
scalar SearchType scalar IssueState scalar PullRequestState scalar MilestoneState
scalar IssueFilters scalar IssueOrder scalar LabelOrder scalar MilestoneOrder scalar RefOrder scalar ReleaseOrder
scalar LanguageOrder scalar IssueCommentOrder scalar PullRequestReviewState
scalar CheckRunFilter scalar CheckSuiteFilter

type Query {
  viewer: User
  rateLimit: RateLimit
  repository(owner: String!, name: String!, followRenames: Boolean): LinkedRepository
  node(id: ID!): Node
  nodes(ids: [ID!]!): [Node]
  search(query: String!, type: SearchType!, first: Int, last: Int, after: String, before: String): Search
}
type RateLimit { limit: Any cost: Any remaining: Any resetAt: Any used: Any nodeCount: Any }
type PageInfo { hasNextPage: Any endCursor: Any hasPreviousPage: Any startCursor: Any }
type Count { totalCount: Any }
interface Node { id: Any }

interface Actor { login: Any url: Any avatarUrl: Any resourcePath: Any }
interface RepositoryOwner { id: Any login: Any url: Any avatarUrl: Any resourcePath: Any }
type User implements Node & Actor & RepositoryOwner { id: Any databaseId: Any login: Any name: Any url: Any avatarUrl: Any resourcePath: Any }
type Organization implements Node & Actor & RepositoryOwner { id: Any databaseId: Any login: Any name: Any url: Any avatarUrl: Any resourcePath: Any }
type Bot implements Node & Actor { id: Any databaseId: Any login: Any url: Any avatarUrl: Any resourcePath: Any }
type Mannequin implements Node & Actor { id: Any databaseId: Any login: Any url: Any avatarUrl: Any resourcePath: Any }
type Team implements Node { id: Any name: Any slug: Any url: Any organization: Organization }
union Assignee = User | Bot | Mannequin | Organization
union RequestedReviewer = User | Bot | Mannequin | Team
type Users { nodes: [User] edges: [UserEdge] totalCount: Any pageInfo: PageInfo }
type UserEdge { node: User cursor: Any }
type Assignees { nodes: [Assignee] totalCount: Any pageInfo: PageInfo }

"Any repository, by name only: a fork's parent can be one that the project has nothing to do with."
interface Repository {
  id: Any databaseId: Any name: Any nameWithOwner: Any url: Any description: Any owner: RepositoryOwner
  isPrivate: Any isFork: Any isArchived: Any visibility: Any hasIssuesEnabled: Any hasWikiEnabled: Any
  viewerPermission: Any defaultBranchRef: BranchName
}
interface BranchName { name: Any }

type LinkedRepository implements Node & Repository {
  id: Any databaseId: Any name: Any nameWithOwner: Any url: Any description: Any owner: RepositoryOwner
  isPrivate: Any isFork: Any isArchived: Any visibility: Any hasIssuesEnabled: Any hasWikiEnabled: Any
  viewerPermission: Any defaultBranchRef: Ref
  parent: Repository templateRepository: Repository
  archivedAt: Any createdAt: Any updatedAt: Any pushedAt: Any diskUsage: Any forkCount: Any stargazerCount: Any
  homepageUrl: Any mirrorUrl: Any openGraphImageUrl: Any resourcePath: Any securityPolicyUrl: Any sshUrl: Any
  hasDiscussionsEnabled: Any hasProjectsEnabled: Any isBlankIssuesEnabled: Any isEmpty: Any isInOrganization: Any
  isMirror: Any isSecurityPolicyEnabled: Any isTemplate: Any isUserConfigurationRepository: Any
  usesCustomOpenGraphImage: Any deleteBranchOnMerge: Any mergeCommitAllowed: Any rebaseMergeAllowed: Any
  squashMergeAllowed: Any autoMergeAllowed: Any viewerCanAdminister: Any viewerDefaultMergeMethod: Any
  viewerHasStarred: Any viewerSubscription: Any shortDescriptionHTML: Any
  codeOfConduct: Link contactLinks: [Link] fundingLinks: [Link] licenseInfo: License primaryLanguage: Language
  issueTemplates: [Template] pullRequestTemplates: [Template] watchers: Count stargazers: Count
  languages(first: Int, last: Int, after: String, before: String, orderBy: LanguageOrder): Languages
  repositoryTopics(first: Int, last: Int, after: String, before: String): Topics
  assignableUsers(first: Int, last: Int, after: String, before: String, query: String): Users
  mentionableUsers(first: Int, last: Int, after: String, before: String, query: String): Users
  label(name: String!): Label
  labels(first: Int, last: Int, after: String, before: String, query: String, orderBy: LabelOrder): Labels
  milestone(number: Int!): Milestone
  issueTypes(first: Int, last: Int, after: String, before: String): IssueTypes
  milestones(first: Int, last: Int, after: String, before: String, query: String, states: [MilestoneState!], orderBy: MilestoneOrder): Milestones
  issue(number: Int!): Issue
  issueOrPullRequest(number: Int!): IssueOrPullRequest
  issues(first: Int, last: Int, after: String, before: String, states: [IssueState!], labels: [String!], filterBy: IssueFilters, orderBy: IssueOrder): Issues
  pullRequest(number: Int!): PullRequest
  pullRequests(first: Int, last: Int, after: String, before: String, states: [PullRequestState!], labels: [String!], headRefName: String, baseRefName: String, orderBy: IssueOrder): PullRequests
  latestRelease: Release
  release(tagName: String!): Release
  releases(first: Int, last: Int, after: String, before: String, orderBy: ReleaseOrder): Releases
  ref(qualifiedName: String!): Ref
  refs(refPrefix: String!, first: Int, last: Int, after: String, before: String, query: String, orderBy: RefOrder): Refs
  object(expression: String, oid: GitObjectID): GitObject
}
type Link { key: Any name: Any url: Any about: Any platform: Any }
type License { key: Any name: Any nickname: Any spdxId: Any url: Any }
type Template { name: Any title: Any body: Any about: Any filename: Any }
type Language { name: Any color: Any }
type Languages { edges: [LanguageEdge] nodes: [Language] totalCount: Any totalSize: Any pageInfo: PageInfo }
type LanguageEdge { size: Any node: Language }
type Topics { nodes: [RepositoryTopic] totalCount: Any pageInfo: PageInfo }
type RepositoryTopic { topic: Topic url: Any }
type Topic { name: Any }

interface GitObject { id: Any oid: Any abbreviatedOid: Any commitUrl: Any }
type Ref implements Node & BranchName {
  id: Any name: Any prefix: Any target: GitObject repository: Repository
  branchProtectionRule: BranchProtection compare(headRef: String!): Comparison
}
type BranchProtection { requiresStrictStatusChecks: Any requiredApprovingReviewCount: Any requiredStatusCheckContexts: Any }
type Comparison { aheadBy: Any behindBy: Any status: Any }
type Refs { nodes: [Ref] edges: [RefEdge] totalCount: Any pageInfo: PageInfo }
type RefEdge { node: Ref cursor: Any }
type Tag implements Node & GitObject { id: Any oid: Any abbreviatedOid: Any commitUrl: Any name: Any message: Any target: GitObject tagger: GitActor }
type Blob implements Node & GitObject { id: Any oid: Any abbreviatedOid: Any commitUrl: Any text: Any byteSize: Any isBinary: Any isTruncated: Any }
type Tree implements Node & GitObject { id: Any oid: Any abbreviatedOid: Any commitUrl: Any entries: [TreeEntry] }
type TreeEntry { name: Any path: Any type: Any mode: Any oid: Any size: Any object: GitObject }
type GitActor { name: Any email: Any date: Any user: User }
type GitActors { nodes: [GitActor] totalCount: Any pageInfo: PageInfo }
type Commit implements Node & GitObject {
  id: Any oid: Any abbreviatedOid: Any commitUrl: Any url: Any message: Any messageHeadline: Any messageBody: Any
  authoredDate: Any committedDate: Any additions: Any deletions: Any changedFilesIfAvailable: Any tree: Tree
  author: GitActor committer: GitActor
  authors(first: Int, last: Int, after: String, before: String): GitActors
  parents(first: Int, last: Int, after: String, before: String): Commits
  history(first: Int, last: Int, after: String, before: String, path: String): Commits
  checkSuites(first: Int, last: Int, after: String, before: String, filterBy: CheckSuiteFilter): CheckSuites
  status: CommitStatus statusCheckRollup: StatusCheckRollup
}
type Commits { nodes: [Commit] edges: [CommitEdge] totalCount: Any pageInfo: PageInfo }
type CommitEdge { node: Commit cursor: Any }
type CommitStatus { id: Any state: Any contexts: [StatusContext] }
type StatusCheckRollup {
  id: Any state: Any contexts(first: Int, last: Int, after: String, before: String): StatusCheckRollupContexts
}
type StatusCheckRollupContexts {
  nodes: [StatusCheckRollupContext] totalCount: Any pageInfo: PageInfo checkRunCount: Any statusContextCount: Any
  checkRunCountsByState: [StateCount] statusContextCountsByState: [StateCount]
}
type StateCount { state: Any count: Any }
union StatusCheckRollupContext = CheckRun | StatusContext
type StatusContext implements Node {
  id: Any context: Any state: Any targetUrl: Any createdAt: Any description: Any avatarUrl: Any creator: Actor
  isRequired(pullRequestId: ID, pullRequestNumber: Int): Any
}
type CheckRun implements Node {
  id: Any databaseId: Any name: Any status: Any conclusion: Any startedAt: Any completedAt: Any detailsUrl: Any
  url: Any permalink: Any title: Any summary: Any text: Any checkSuite: CheckSuite
  isRequired(pullRequestId: ID, pullRequestNumber: Int): Any
}
type CheckRuns { nodes: [CheckRun] totalCount: Any pageInfo: PageInfo }
type CheckSuite implements Node {
  id: Any databaseId: Any status: Any conclusion: Any createdAt: Any updatedAt: Any url: Any app: App
  workflowRun: WorkflowRun
  checkRuns(first: Int, last: Int, after: String, before: String, filterBy: CheckRunFilter): CheckRuns
}
type CheckSuites { nodes: [CheckSuite] totalCount: Any pageInfo: PageInfo }
type App { name: Any slug: Any databaseId: Any }
type WorkflowRun implements Node { id: Any databaseId: Any event: Any runNumber: Any createdAt: Any url: Any workflow: Workflow }
type Workflow { id: Any databaseId: Any name: Any state: Any url: Any }

type Release implements Node {
  id: Any databaseId: Any name: Any tagName: Any description: Any url: Any createdAt: Any publishedAt: Any
  updatedAt: Any isDraft: Any isLatest: Any isPrerelease: Any immutable: Any author: User tagCommit: Commit
  releaseAssets(first: Int, last: Int, after: String, before: String, name: String): ReleaseAssets
}
type Releases { nodes: [Release] edges: [ReleaseEdge] totalCount: Any pageInfo: PageInfo }
type ReleaseEdge { node: Release cursor: Any }
type ReleaseAssets { nodes: [ReleaseAsset] totalCount: Any pageInfo: PageInfo }
type ReleaseAsset { id: Any name: Any size: Any contentType: Any digest: Any downloadCount: Any downloadUrl: Any url: Any createdAt: Any updatedAt: Any }

type Label implements Node { id: Any name: Any description: Any color: Any isDefault: Any url: Any createdAt: Any updatedAt: Any }
type Labels { nodes: [Label] edges: [LabelEdge] totalCount: Any pageInfo: PageInfo }
type LabelEdge { node: Label cursor: Any }
type Milestone implements Node { id: Any number: Any title: Any description: Any dueOn: Any state: Any url: Any closedAt: Any createdAt: Any progressPercentage: Any }
type Milestones { nodes: [Milestone] totalCount: Any pageInfo: PageInfo }
type ReactionGroup { content: Any createdAt: Any viewerHasReacted: Any users: Count reactors: Count }
type IssueType { id: Any name: Any description: Any color: Any isEnabled: Any }
type IssueTypes { nodes: [IssueType] totalCount: Any pageInfo: PageInfo }
type ProjectItems { nodes: [ProjectItem] totalCount: Any pageInfo: PageInfo }
type ProjectItem { id: Any project: ProjectTitle fieldValueByName(name: String!): ProjectV2ItemFieldValue }
type ProjectTitle { id: Any title: Any number: Any }
union ProjectV2ItemFieldValue = ProjectV2ItemFieldSingleSelectValue
type ProjectV2ItemFieldSingleSelectValue { optionId: Any name: Any }

"An issue or pull request that can be of another repository."
type Reference { id: Any number: Any url: Any repository: Repository }
type References { nodes: [Reference] totalCount: Any pageInfo: PageInfo }
union IssueOrPullRequest = Issue | PullRequest
type Search { issueCount: Any nodes: [IssueOrPullRequest] edges: [SearchEdge] pageInfo: PageInfo }
type SearchEdge { node: IssueOrPullRequest cursor: Any }
type LinkedBranches { nodes: [LinkedBranch] totalCount: Any pageInfo: PageInfo }
type LinkedBranch { id: Any ref: Ref }
type SubIssuesSummary { total: Any completed: Any percentCompleted: Any }
type IssueComment implements Node {
  id: Any databaseId: Any fullDatabaseId: Any body: Any bodyText: Any createdAt: Any updatedAt: Any url: Any
  author: Actor authorAssociation: Any includesCreatedEdit: Any isMinimized: Any minimizedReason: Any
  viewerDidAuthor: Any reactionGroups: [ReactionGroup]
}
type IssueComments { nodes: [IssueComment] edges: [IssueCommentEdge] totalCount: Any pageInfo: PageInfo }
type IssueCommentEdge { node: IssueComment cursor: Any }
type Issue implements Node {
  id: Any databaseId: Any fullDatabaseId: Any number: Any title: Any body: Any bodyText: Any state: Any url: Any
  stateReason: Any closed: Any closedAt: Any createdAt: Any updatedAt: Any lastEditedAt: Any locked: Any
  activeLockReason: Any isPinned: Any includesCreatedEdit: Any viewerDidAuthor: Any authorAssociation: Any
  author: Actor milestone: Milestone reactionGroups: [ReactionGroup] repository: Repository issueType: IssueType
  assignees(first: Int, last: Int, after: String, before: String): Users
  assignedActors(first: Int, last: Int, after: String, before: String): Assignees
  labels(first: Int, last: Int, after: String, before: String, orderBy: LabelOrder): Labels
  comments(first: Int, last: Int, after: String, before: String, orderBy: IssueCommentOrder): IssueComments
  projectItems(first: Int, last: Int, after: String, before: String, includeArchived: Boolean): ProjectItems
  closedByPullRequestsReferences(first: Int, last: Int, after: String, before: String, includeClosedPrs: Boolean): References
  linkedBranches(first: Int, last: Int, after: String, before: String): LinkedBranches
  subIssuesSummary: SubIssuesSummary
}
type Issues { nodes: [Issue] edges: [IssueEdge] totalCount: Any pageInfo: PageInfo }
type IssueEdge { node: Issue cursor: Any }
type PullRequest implements Node {
  id: Any databaseId: Any fullDatabaseId: Any number: Any title: Any body: Any bodyText: Any state: Any url: Any
  permalink: Any closed: Any closedAt: Any createdAt: Any updatedAt: Any lastEditedAt: Any locked: Any
  activeLockReason: Any includesCreatedEdit: Any viewerDidAuthor: Any authorAssociation: Any
  isDraft: Any isCrossRepository: Any merged: Any mergedAt: Any mergeable: Any mergeStateStatus: Any
  additions: Any deletions: Any changedFiles: Any maintainerCanModify: Any reviewDecision: Any
  baseRefName: Any baseRefOid: Any headRefName: Any headRefOid: Any isInMergeQueue: Any isMergeQueueEnabled: Any
  viewerCanUpdateBranch: Any viewerCanEnableAutoMerge: Any viewerCanMergeAsAdmin: Any totalCommentsCount: Any
  author: Actor mergedBy: Actor milestone: Milestone reactionGroups: [ReactionGroup] repository: Repository
  baseRepository: Repository headRepository: Repository headRepositoryOwner: RepositoryOwner
  baseRef: Ref mergeCommit: Commit potentialMergeCommit: Commit statusCheckRollup: StatusCheckRollup
  autoMergeRequest: AutoMergeRequest mergeQueueEntry: MergeQueueEntry
  assignees(first: Int, last: Int, after: String, before: String): Users
  assignedActors(first: Int, last: Int, after: String, before: String): Assignees
  labels(first: Int, last: Int, after: String, before: String, orderBy: LabelOrder): Labels
  comments(first: Int, last: Int, after: String, before: String, orderBy: IssueCommentOrder): IssueComments
  commits(first: Int, last: Int, after: String, before: String): PullRequestCommits
  files(first: Int, last: Int, after: String, before: String): ChangedFiles
  reviews(first: Int, last: Int, after: String, before: String, states: [PullRequestReviewState!], author: String): Reviews
  latestReviews(first: Int, last: Int, after: String, before: String, writersOnly: Boolean): Reviews
  latestOpinionatedReviews(first: Int, last: Int, after: String, before: String, writersOnly: Boolean): Reviews
  reviewRequests(first: Int, last: Int, after: String, before: String): ReviewRequests
  reviewThreads(first: Int, last: Int, after: String, before: String): ReviewThreads
  projectItems(first: Int, last: Int, after: String, before: String, includeArchived: Boolean): ProjectItems
  closingIssuesReferences(first: Int, last: Int, after: String, before: String, userLinkedOnly: Boolean): References
}
type PullRequests { nodes: [PullRequest] edges: [PullRequestEdge] totalCount: Any pageInfo: PageInfo }
type PullRequestEdge { node: PullRequest cursor: Any }
type AutoMergeRequest { authorEmail: Any commitBody: Any commitHeadline: Any mergeMethod: Any enabledAt: Any enabledBy: Actor }
type MergeQueueEntry { id: Any position: Any state: Any enqueuedAt: Any estimatedTimeToMerge: Any }
type PullRequestCommits { nodes: [PullRequestCommit] edges: [PullRequestCommitEdge] totalCount: Any pageInfo: PageInfo }
type PullRequestCommitEdge { node: PullRequestCommit cursor: Any }
type PullRequestCommit implements Node { id: Any url: Any commit: Commit }
type ChangedFiles { nodes: [ChangedFile] totalCount: Any pageInfo: PageInfo }
type ChangedFile { path: Any additions: Any deletions: Any changeType: Any viewerViewedState: Any }
type ReviewRequests { nodes: [ReviewRequest] totalCount: Any pageInfo: PageInfo }
type ReviewRequest { id: Any asCodeOwner: Any requestedReviewer: RequestedReviewer }
type Reviews { nodes: [PullRequestReview] totalCount: Any pageInfo: PageInfo }
type PullRequestReview implements Node {
  id: Any databaseId: Any fullDatabaseId: Any body: Any state: Any url: Any createdAt: Any submittedAt: Any
  author: Actor authorAssociation: Any commit: Commit reactionGroups: [ReactionGroup]
  comments(first: Int, last: Int, after: String, before: String): ReviewComments
}
type ReviewThreads { nodes: [PullRequestReviewThread] totalCount: Any pageInfo: PageInfo }
type PullRequestReviewThread implements Node {
  id: Any path: Any line: Any startLine: Any originalLine: Any originalStartLine: Any diffSide: Any
  startDiffSide: Any subjectType: Any isResolved: Any isOutdated: Any isCollapsed: Any resolvedBy: User
  viewerCanResolve: Any viewerCanReply: Any
  comments(first: Int, last: Int, after: String, before: String): ReviewComments
}
type ReviewComments { nodes: [PullRequestReviewComment] totalCount: Any pageInfo: PageInfo }
type PullRequestReviewComment implements Node {
  id: Any databaseId: Any fullDatabaseId: Any body: Any bodyText: Any path: Any line: Any startLine: Any
  originalLine: Any originalStartLine: Any diffHunk: Any outdated: Any state: Any url: Any createdAt: Any
  updatedAt: Any author: Actor authorAssociation: Any isMinimized: Any minimizedReason: Any commit: Commit
  originalCommit: Commit replyTo: PullRequestReviewComment pullRequestReview: PullRequestReview
  reactionGroups: [ReactionGroup]
}
`
