// Orca Team: a file can have a second name in a folder outside its project, such as in the home of someone who
// lost the project. Through that name they would go on reading and changing it, so the project gets a copy.
import { runAccountCommand, type AccountCommand } from './account-commands'
import { ORCA_AS } from './account-launch'

const PYTHON = '/usr/bin/python3'

/**
 * Runs as the project's account. Names of one file inside the project stay one file, as in a package store.
 * Prints the files it could not replace.
 */
export const BREAK_OUTSIDE_LINKS = `
import os, shutil, stat, sys, uuid
sys.stdout.reconfigure(errors='backslashreplace')
found = {}
def look(path):
    try:
        return os.lstat(path)
    except OSError:
        return None
for folder in sys.argv[1:]:
    top = look(folder)
    for at, folders, files in os.walk(folder):
        inner = [(name, look(os.path.join(at, name))) for name in folders]
        folders[:] = [name for name, info in inner if info and top and info.st_dev == top.st_dev]
        for name in files:
            info = look(os.path.join(at, name))
            if info and stat.S_ISREG(info.st_mode) and info.st_nlink > 1:
                found.setdefault((info.st_dev, info.st_ino), []).append(os.path.join(at, name))
def beside(path):
    return os.path.join(os.path.dirname(path), '.orca-' + uuid.uuid4().hex)
def private(path, flags):
    return os.open(path, flags, 0o600)
def copy(source, before, fresh):
    with open(fresh, 'xb', opener=private) as target:
        shutil.copyfileobj(source, target, 1 << 20)
        target.flush()
        os.fchmod(target.fileno(), before.st_mode & 0o777)
    os.utime(fresh, ns=(before.st_atime_ns, before.st_mtime_ns))
def replace(names, inode):
    """Whether the file has no other names now, or false when it changed meanwhile."""
    with open(os.open(names[0], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as source:
        before = os.fstat(source.fileno())
        if before.st_ino != inode or before.st_nlink <= len(names):
            return True
        fresh = beside(names[0])
        try:
            copy(source, before, fresh)
            now = os.fstat(source.fileno())
            if (now.st_size, now.st_mtime_ns) != (before.st_size, before.st_mtime_ns):
                return False
            for name in names[1:]:
                again = beside(name)
                os.link(fresh, again)
                os.rename(again, name)
            os.rename(fresh, names[0])
            return True
        finally:
            if os.path.lexists(fresh):
                os.unlink(fresh)
for (_, inode), names in found.items():
    try:
        if not any(replace(names, inode) for _ in range(5)):
            print(names[0])
    except FileNotFoundError:
        pass
    except OSError:
        print(names[0])
`

export async function breakOutsideLinks(
  account: number,
  folders: readonly string[],
  run: AccountCommand = runAccountCommand
): Promise<void> {
  if (folders.length === 0) {
    return
  }
  const program = [PYTHON, '-I', '-S', '-c', BREAK_OUTSIDE_LINKS, ...folders]
  const left = await run(ORCA_AS, [String(account), '--', ...program])
  if (left.trim()) {
    console.warn(
      `[team] these files may still be reached from outside their project:\n${left.trim().slice(0, 4_000)}`
    )
  }
}
