// orca-as: the one program in this image that may change account. The server uses it to start a person's
// terminals and agents under that person's own account. It runs in place, so the program keeps its
// process id and terminal, and it gives up every right for good before the program starts.
// Only the server's account may run it (root:orca, 0750), and only people's accounts can be asked for.
// Usage: orca-as <account> -- <program> [args...]
//        orca-as <account> --stop            ends everything that account is running
#define _GNU_SOURCE
#include <errno.h>
#include <grp.h>
#include <linux/capability.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

enum { FIRST_ACCOUNT = 20001, LAST_ACCOUNT = 59999, SERVER = 10001 };

static void refuse(const char *why) {
  fprintf(stderr, "orca-as: %s\n", why);
  _exit(126);
}

static unsigned int account_of(const char *text) {
  unsigned int id = 0;
  if (!*text || strlen(text) != 5) refuse("not a person's account");
  for (const char *at = text; *at; at++) {
    if (*at < '0' || *at > '9') refuse("not a person's account");
    id = id * 10 + (unsigned int)(*at - '0');
  }
  if (id < FIRST_ACCOUNT || id > LAST_ACCOUNT) refuse("not a person's account");
  return id;
}

static void become(unsigned int id) {
  struct __user_cap_header_struct header = {_LINUX_CAPABILITY_VERSION_3, 0};
  struct __user_cap_data_struct none[2] = {{0}};
  if (setgroups(0, NULL) || setresgid(id, id, id) || setresuid(id, id, id)) {
    refuse("could not change account");
  }
  if (prctl(PR_CAP_AMBIENT, PR_CAP_AMBIENT_CLEAR_ALL, 0, 0, 0) || syscall(SYS_capset, &header, none) ||
      prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) {
    refuse("could not give up its rights");
  }
  uid_t real, effective, saved;
  if (getresuid(&real, &effective, &saved) || real != id || effective != id || saved != id ||
      getgroups(0, NULL) != 0 || setuid(SERVER) == 0 || setuid(0) == 0) {
    refuse("kept rights it should have lost");
  }
}

int main(int argc, char **argv) {
  if (argc == 3 && strcmp(argv[2], "--stop") == 0) {
    become(account_of(argv[1]));
    // Everything this account may signal, which is its own programs only; this one is spared.
    if (kill(-1, SIGKILL) && errno != ESRCH) refuse("could not stop the account's programs");
    return 0;
  }
  if (argc < 4 || strcmp(argv[2], "--") != 0) {
    refuse("usage: orca-as <account> -- <program> [args...] | orca-as <account> --stop");
  }
  // The server entered the current folder with its own rights; the person must be able to as well.
  char *here = getcwd(NULL, 0);
  become(account_of(argv[1]));
  if (!here || chdir(here)) refuse("this account can't use the folder it was to start in");
  // Nothing the server had open goes along, except the program's own input and output.
  if (syscall(SYS_close_range, 3U, ~0U, 0U)) refuse("could not close the server's files");
  // The server's umask hides files from everyone; the project folder decides who gets in.
  umask(022);
  execvp(argv[3], argv + 3);
  int error = errno;
  fprintf(stderr, "orca-as: %s: %s\n", argv[3], strerror(error));
  return error == ENOENT ? 127 : 126;
}
