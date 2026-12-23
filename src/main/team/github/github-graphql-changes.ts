// Orca Team: what a project's chats may change through GitHub's GraphQL. Nothing that outlasts the project's
// repository or reaches past it: no deleting or moving of issues, no projects, no settings.

/** Beside `GITHUB_READS`. An input holds only fields named here, so that no other way to name a repository
 *  than its id gets by. The ids of projects are named because gh sends them empty. */
export const GITHUB_CHANGES = `
scalar IssueClosedStateReason scalar LockReason scalar ReactionContent scalar DiffSide
scalar PullRequestReviewThreadSubjectType scalar DraftPullRequestReviewComment
scalar DraftPullRequestReviewThread scalar PullRequestReviewEvent scalar PullRequestMergeMethod
scalar PullRequestBranchUpdateMethod scalar PullRequestUpdateState

type Mutation {
  createPullRequest(input: CreatePullRequestInput!): PullRequestChanged
  updatePullRequest(input: UpdatePullRequestInput!): PullRequestChanged
  closePullRequest(input: ClosePullRequestInput!): PullRequestChanged
  reopenPullRequest(input: ReopenPullRequestInput!): PullRequestChanged
  mergePullRequest(input: MergePullRequestInput!): PullRequestChanged
  revertPullRequest(input: RevertPullRequestInput!): PullRequestChanged
  enablePullRequestAutoMerge(input: EnablePullRequestAutoMergeInput!): PullRequestChanged
  disablePullRequestAutoMerge(input: DisablePullRequestAutoMergeInput!): PullRequestChanged
  enqueuePullRequest(input: EnqueuePullRequestInput!): PullRequestChanged
  dequeuePullRequest(input: DequeuePullRequestInput!): PullRequestChanged
  markPullRequestReadyForReview(input: MarkPullRequestReadyForReviewInput!): PullRequestChanged
  convertPullRequestToDraft(input: ConvertPullRequestToDraftInput!): PullRequestChanged
  updatePullRequestBranch(input: UpdatePullRequestBranchInput!): PullRequestChanged
  requestReviews(input: RequestReviewsInput!): PullRequestChanged
  requestReviewsByLogin(input: RequestReviewsByLoginInput!): PullRequestChanged
  addPullRequestReview(input: AddPullRequestReviewInput!): ReviewChanged
  submitPullRequestReview(input: SubmitPullRequestReviewInput!): ReviewChanged
  dismissPullRequestReview(input: DismissPullRequestReviewInput!): ReviewChanged
  addPullRequestReviewThread(input: AddPullRequestReviewThreadInput!): ReviewChanged
  addPullRequestReviewThreadReply(input: AddPullRequestReviewThreadReplyInput!): ReviewChanged
  resolveReviewThread(input: ResolveReviewThreadInput!): ReviewChanged
  unresolveReviewThread(input: UnresolveReviewThreadInput!): ReviewChanged
  createIssue(input: CreateIssueInput!): IssueChanged
  updateIssue(input: UpdateIssueInput!): IssueChanged
  closeIssue(input: CloseIssueInput!): IssueChanged
  reopenIssue(input: ReopenIssueInput!): IssueChanged
  pinIssue(input: PinIssueInput!): IssueChanged
  unpinIssue(input: UnpinIssueInput!): IssueChanged
  createLinkedBranch(input: CreateLinkedBranchInput!): IssueChanged
  addComment(input: AddCommentInput!): CommentChanged
  updateIssueComment(input: UpdateIssueCommentInput!): CommentChanged
  deleteIssueComment(input: DeleteIssueCommentInput!): CommentChanged
  addReaction(input: AddReactionInput!): Changed
  removeReaction(input: RemoveReactionInput!): Changed
  addLabelsToLabelable(input: AddLabelsToLabelableInput!): Changed
  removeLabelsFromLabelable(input: RemoveLabelsFromLabelableInput!): Changed
  addAssigneesToAssignable(input: AddAssigneesToAssignableInput!): Changed
  removeAssigneesFromAssignable(input: RemoveAssigneesFromAssignableInput!): Changed
  replaceActorsForAssignable(input: ReplaceActorsForAssignableInput!): Changed
  lockLockable(input: LockLockableInput!): Changed
  unlockLockable(input: UnlockLockableInput!): Changed
}
type Changed { clientMutationId: Any lockedRecord: Lock unlockedRecord: Lock }
type Lock { locked: Any activeLockReason: Any }
type PullRequestChanged { clientMutationId: Any pullRequest: PullRequest revertPullRequest: PullRequest mergeQueueEntry: MergeQueueEntry }
type ReviewChanged { clientMutationId: Any pullRequestReview: PullRequestReview thread: PullRequestReviewThread comment: PullRequestReviewComment }
type IssueChanged { clientMutationId: Any issue: Issue linkedBranch: LinkedBranch }
type CommentChanged { clientMutationId: Any commentEdge: IssueCommentEdge issueComment: IssueComment }

input CreatePullRequestInput {
  clientMutationId: String repositoryId: ID! headRepositoryId: ID baseRefName: String! headRefName: String!
  title: String! body: String draft: Boolean maintainerCanModify: Boolean
}
input UpdatePullRequestInput {
  clientMutationId: String pullRequestId: ID! baseRefName: String title: String body: String
  state: PullRequestUpdateState maintainerCanModify: Boolean milestoneId: ID labelIds: [ID!] assigneeIds: [ID!]
  projectIds: [ID!]
}
input ClosePullRequestInput { clientMutationId: String pullRequestId: ID! }
input ReopenPullRequestInput { clientMutationId: String pullRequestId: ID! }
input MarkPullRequestReadyForReviewInput { clientMutationId: String pullRequestId: ID! }
input ConvertPullRequestToDraftInput { clientMutationId: String pullRequestId: ID! }
input DisablePullRequestAutoMergeInput { clientMutationId: String pullRequestId: ID! }
input DequeuePullRequestInput { clientMutationId: String id: ID! }
input EnqueuePullRequestInput { clientMutationId: String pullRequestId: ID! jump: Boolean expectedHeadOid: GitObjectID }
input MergePullRequestInput {
  clientMutationId: String pullRequestId: ID! commitHeadline: String commitBody: String
  expectedHeadOid: GitObjectID mergeMethod: PullRequestMergeMethod authorEmail: String
}
input EnablePullRequestAutoMergeInput {
  clientMutationId: String pullRequestId: ID! commitHeadline: String commitBody: String
  expectedHeadOid: GitObjectID mergeMethod: PullRequestMergeMethod authorEmail: String
}
input RevertPullRequestInput { clientMutationId: String pullRequestId: ID! title: String body: String draft: Boolean }
input UpdatePullRequestBranchInput {
  clientMutationId: String pullRequestId: ID! expectedHeadOid: GitObjectID updateMethod: PullRequestBranchUpdateMethod
}
input RequestReviewsInput {
  clientMutationId: String pullRequestId: ID! userIds: [ID!] botIds: [ID!] teamIds: [ID!] union: Boolean
}
input RequestReviewsByLoginInput {
  clientMutationId: String pullRequestId: ID! userLogins: [String!] botLogins: [String!] teamSlugs: [String!]
  union: Boolean
}
input AddPullRequestReviewInput {
  clientMutationId: String pullRequestId: ID! commitOID: GitObjectID body: String event: PullRequestReviewEvent
  comments: [DraftPullRequestReviewComment] threads: [DraftPullRequestReviewThread]
}
input SubmitPullRequestReviewInput {
  clientMutationId: String pullRequestId: ID pullRequestReviewId: ID event: PullRequestReviewEvent! body: String
}
input DismissPullRequestReviewInput { clientMutationId: String pullRequestReviewId: ID! message: String! }
input AddPullRequestReviewThreadInput {
  clientMutationId: String pullRequestId: ID pullRequestReviewId: ID path: String body: String! line: Int
  side: DiffSide startLine: Int startSide: DiffSide subjectType: PullRequestReviewThreadSubjectType
}
input AddPullRequestReviewThreadReplyInput {
  clientMutationId: String pullRequestReviewId: ID pullRequestReviewThreadId: ID! body: String!
}
input ResolveReviewThreadInput { clientMutationId: String threadId: ID! }
input UnresolveReviewThreadInput { clientMutationId: String threadId: ID! }
input CreateIssueInput {
  clientMutationId: String repositoryId: ID! title: String! body: String issueTemplate: String milestoneId: ID
  issueTypeId: ID parentIssueId: ID labelIds: [ID!] assigneeIds: [ID!] projectIds: [ID!] projectV2Ids: [ID!]
}
input UpdateIssueInput {
  clientMutationId: String id: ID! title: String body: String state: IssueState milestoneId: ID issueTypeId: ID
  labelIds: [ID!] assigneeIds: [ID!] projectIds: [ID!]
}
input CloseIssueInput { clientMutationId: String issueId: ID! stateReason: IssueClosedStateReason duplicateIssueId: ID }
input ReopenIssueInput { clientMutationId: String issueId: ID! }
input PinIssueInput { clientMutationId: String issueId: ID! }
input UnpinIssueInput { clientMutationId: String issueId: ID! }
input CreateLinkedBranchInput { clientMutationId: String issueId: ID! oid: GitObjectID! name: String repositoryId: ID }
input AddCommentInput { clientMutationId: String subjectId: ID! body: String! }
input UpdateIssueCommentInput { clientMutationId: String id: ID! body: String! }
input DeleteIssueCommentInput { clientMutationId: String id: ID! }
input AddReactionInput { clientMutationId: String subjectId: ID! content: ReactionContent! }
input RemoveReactionInput { clientMutationId: String subjectId: ID! content: ReactionContent! }
input AddLabelsToLabelableInput { clientMutationId: String labelableId: ID! labelIds: [ID!]! }
input RemoveLabelsFromLabelableInput { clientMutationId: String labelableId: ID! labelIds: [ID!]! }
input AddAssigneesToAssignableInput { clientMutationId: String assignableId: ID! assigneeIds: [ID!]! }
input RemoveAssigneesFromAssignableInput { clientMutationId: String assignableId: ID! assigneeIds: [ID!]! }
input ReplaceActorsForAssignableInput { clientMutationId: String assignableId: ID! actorIds: [ID!] actorLogins: [String!] }
input LockLockableInput { clientMutationId: String lockableId: ID! lockReason: LockReason }
input UnlockLockableInput { clientMutationId: String lockableId: ID! }
`
