// Orca Team: the calls of `node:fs/promises` with which Orca links a bot's own skills in its home, under the same names,
// so that code stays as Orca has it. With separate accounts the bot could swap a folder in there for a link at any
// moment, and the server would then make or remove links elsewhere. These can't leave the home. Anywhere else, and
// without separate accounts, they are Node's own.
import * as fs from 'node:fs/promises'
import type { Dirent, Stats } from 'node:fs'
import { makeOwnFolder, onOwnEntry, readOwnFolder } from './files-in-folders'

export const lstat = (path: string): Promise<Stats> => onOwnEntry(path, (at) => fs.lstat(at))

export const readlink = (path: string): Promise<string> => onOwnEntry(path, (at) => fs.readlink(at))

export const unlink = (path: string): Promise<void> => onOwnEntry(path, (at) => fs.unlink(at))

export const rmdir = (path: string): Promise<void> => onOwnEntry(path, (at) => fs.rmdir(at))

export const symlink = (target: string, path: string, type: 'dir' | 'junction'): Promise<void> =>
  onOwnEntry(path, (at) => fs.symlink(target, at, type))

export const readdir = (path: string, _options: { withFileTypes: true }): Promise<Dirent[]> =>
  readOwnFolder(path)

export const mkdir = (path: string, options?: { recursive: true }): Promise<void> =>
  options ? makeOwnFolder(path) : onOwnEntry(path, (at) => fs.mkdir(at))
