/** Whether a clone can go into its folder; `taken` suggests a free name beside it. */
export type CloneTargetCheck =
  | { status: 'free'; folderName: string; existingDirectory?: true }
  | {
      status: 'taken'
      folderName: string
      reason: 'other-repository' | 'not-empty'
      suggestedFolderName: string | null
    }

export type CloneTargetArgs = { url: string; destination: string; folderName?: string }

export type RepoCloneArgs = CloneTargetArgs & { displayName?: string }

/** A clone that can be cancelled needs a folder of its own making. */
export const CLONE_TARGET_ALREADY_EXISTS_ERROR =
  'The clone folder already exists. Choose a different folder name.'
