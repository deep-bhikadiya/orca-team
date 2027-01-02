# Agents run in chats, not in terminals

On a team server, AI agents such as Claude Code and Codex run in chats only. That goes for everyone, the owner and
admins too. Terminals stay for everything else: Git, dev servers, tests, package managers and your own scripts.

There is nothing to turn on. It comes with team mode, and an Orca that isn't a team server works as before.

## What this means

- **Menus.** The new tab menu, new workspaces, the task and review buttons, automations and the phone offer agents as
  chats, and only agents that have a chat.
- **The server refuses the rest.** An older app, the `orca` command or an agent that starts other agents gets "On this
  server, agents run in chats, not in terminals". Automations that were saved for a terminal, and workers that an agent
  starts, become chats. Such an automation keeps its model, effort and permission, and its chat names the arguments that
  only work in a terminal.
- **Typing the command doesn't work either.** The server looks at what runs in people's terminals and ends an AI agent
  within a few seconds, with the same message. It doesn't matter who installed it, how it was started or whose
  subscription it uses.
- **Terminals don't get the team's sign-ins and API keys.** With [separate accounts](separate-accounts.md) on, the
  system itself keeps them closed there, and the Git hooks and check commands of automations that Orca runs don't get
  the keys either. Without separate accounts, somebody who looks for the files with them can still open those.
- **Projects on an SSH host.** Chats run on the team server itself, so Orca can't start an agent in a project on an SSH
  host of the server.
- **Signing in an agent.** Claude and Codex are signed in under **Settings › AI Provider Accounts**. Any other agent's own
  login command, such as `copilot login`, can't run in an Orca terminal any more. Whoever runs the server does that on
  the server itself, outside Orca, as the account that Orca runs as. With separate accounts on, every project has an
  account of its own and only the Claude and Codex sign-ins are shared with it, so use those two there.

To go on with a conversation that was held in a terminal, open it from the history with **Resume in New Chat**, or tap it
in the phone's history. That works for Claude, Codex, Antigravity, DeepSeek Harness, Droid, GitHub Copilot, Grok,
Hermes, Kimi, Muse, OMP, OpenCode, OpenCode 2, Pi and ZCode. For the others, such as Gemini and Cursor, **Hand off to
agent** starts a new chat that gets the last messages and is told where the rest is. An agent's tab from before the
update comes back as a plain terminal.

## Which agents

All that Orca knows. These have a chat: Claude, Codex, Antigravity, Auggie, Cline, CodeBuddy, Cursor, DeepSeek Harness,
Devin, Droid, Gemini, GitHub Copilot, Goose, Grok, Hermes, Kilocode, Kimi, Kiro, MiMo Code, MiniMax Code, Muse, OMP,
OpenCode, OpenCode 2, Pi, Qoder CLI China, Qwen Code and ZCode. The server image comes with Claude and Codex.

These only work in a terminal, so they can't be used on a team server: Aider, Amp, Ante, Autohand Code, Charm (Crush),
Claude Agent Teams, Codebuff, Command Code, Continue, Freebuff, Jcode, Mistral Vibe, OpenClaude, OpenClaw, Prime Agent,
Qoder CLI, Reasonix, Rovo Dev and Trae.

Some ordinary tools share a name with an agent. These go on working: the `goose` database migrations, AWS Copilot,
Atlassian's `acli` without `rovodev`, and the Hermes JavaScript engine. If another program of yours is ended by
mistake, start it under another name, and tell us.

## What it can't stop

The block goes by the names of programs. It keeps people from using agents in terminals in the normal way, but
somebody who sets out to get around it still can:

- **A renamed tool, or one that Orca doesn't know.** The same goes for a script of one's own that calls an AI service
  with one's own key.
- **Something very short.** A command that is done within a second, such as `claude --version`, can finish first.
- **A terminal on another computer.** What runs on a computer that someone reaches with SSH is not looked at.
- **Taking the team's sign-in from a chat.** A chat has to be able to read it, so somebody who has a project could ask
  a chat to show it. Unless people have [their own view of the server](separate-accounts.md#hiding-the-rest-of-the-server), a Git hook or an
  automation's check command in the project can read it too, and can run an agent. Give projects only to people you
  trust with that. Somebody who copied a sign-in earlier can use the copy until you sign in again under
  **Settings › AI Provider Accounts**.
- **Without separate accounts,** chats and terminals run as the same account, so a terminal can open the files with the
  sign-ins. Turn separate accounts on to close that.
