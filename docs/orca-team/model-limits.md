# Which AI models, effort levels and speeds members can use

The owner and admins can limit, for each agent, which models, effort levels and speeds members use. Until they do,
members can use everything.

## Setting limits

1. Open **Settings › Team** and go to **Models, effort and speed**. On the phone it is under **Team** in the
   server's **⋯** menu.
2. Open an agent, such as Claude.
3. Turn on **Limit models** and untick the models that members can't use, or turn on **Limit effort levels** and untick
   the levels. For faster modes, turn on **Limit speed**: members then have only the standard speed, and those that you
   tick. You can do all three.
4. Choose **Save**.

The change reaches open windows at once. The **Activity** list on the same page says who changed the limits of which
agent, and to what. To allow everything again, turn the switches off and save.

- **New models stay blocked.** Once you limit an agent's models, one that comes out later is blocked until you tick it.
- **Names without a version follow the newest one.** In Claude, **Sonnet** is always the newest Sonnet, while
  **Sonnet 5.6** stays that one. If you tick **Sonnet**, members get each new Sonnet as soon as it comes out.
- **Ultracode** is a level of its own in this list. It can't be the only one.
- **The levels you tick count for every model.** A model that has levels, but none of the ticked ones, isn't offered.
  Models without levels, such as Haiku, still are.
- **Speeds** are the modes that answer faster and cost more, or the other way round. Claude and Cursor have **Fast**.
  Codex has a list for each model, such as **Fast** and **Ultrafast**. The other agents have none, so they have no
  **Limit speed**. The standard speed can't be blocked, and a speed that comes out later is blocked until you tick it.
  Copilot lists a fast Claude Opus as a model of its own: untick it under **Limit models**.

## Who is limited

Members only. The owner and admins can always use everything.

What counts is who does something, not whose chat it is:

- **In a chat,** each message keeps to the limits of whoever wrote it. An admin can use Opus in a chat where the next
  member can't.
- **An automation** keeps to the limits of the person it belongs to, and one of a bot to those of
  [the bot's person](bots.md).
- **Workers** that an agent starts keep to the limits of whoever wrote the last message in its chat. So do messages that
  it sends to other chats.
- **Work that no person is behind,** such as an answer to a message from a connected chat app, is limited like a
  member's. So is an `orca` command that somebody runs on the server itself, outside Orca's chats and terminals.

## What members see

Members are offered only what they can use, wherever they pick a model, a level or a speed: in chats, new workspaces,
automations, bots and source control, on the desktop, in the browser and on the phone.

The server checks it as well. An older app, the `orca` command or an agent that asks for something else gets an answer
such as "Members of this team can't use Opus in Claude. Pick Sonnet."

Where nobody picks anything, the agent runs on an allowed model, level and speed, also when its own default or the
project's settings name a blocked one. That goes for commit messages and pull request texts too. For those, extra
arguments that a project's settings add don't count for members, because members can change these settings.

**Chats, automations and bots that were already on a blocked model or level stop** at their next message. They say why
and ask for an allowed one. Orca doesn't switch them by itself, so nobody is surprised by other answers than they are
used to. Until somebody picks another, such a chat still shows the one it is on.

**A blocked speed stops none of them,** because the answers stay the same: they go on at the standard speed. In a chat
that an admin set to **Fast**, the admin's messages run fast and a member's don't.

In a shared chat where nobody has picked a model, a level or a speed yet, a member's message can decide it. The chat then
stays on the allowed one it got until somebody picks another, for admins too.

While an admin's turn runs on a blocked model, level or speed, a member's message can't join it. It waits in the queue, or
Orca asks the member to send it again when the agent is done.

## What the limits don't cover

- **Agents that somebody runs outside Orca's chats.** Terminals
  [don't run agents](agents-in-chats.md), with the exceptions listed there. Inside a chat, an agent could start another
  agent's command in its own shell, and pick any model there.
- **Helpers that an agent starts inside itself.** Claude keeps its own helpers, called subagents, to the limits. Other
  agents have no setting for that. In Claude, the project's `.claude/settings.json` can allow more models for the
  subagents, but no higher effort level. Claude can also move to another model by itself when one is overloaded.
- **A turn that is already running.** It goes on with what it started on. When a member answers a question or approves a
  command in an admin's turn, that turn stays on the admin's model.
- **Orca's own small jobs,** such as naming a chat or a branch. They use the model chosen in **Settings**, or for branch
  names the one in the project's settings, which members can change.
- **A worker on another server.** That server's own limits count there.
- **The `orca agent models` command,** when it runs on the server itself. It lists everything, also what a member can't
  use.
