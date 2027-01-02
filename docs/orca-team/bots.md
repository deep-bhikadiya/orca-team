# Each person's own bots

On a team server everyone can have bots of their own, in the browser, the desktop app and the phone app. There is
nothing to turn on. An Orca that isn't a team server works as before.

## Who sees and uses a bot

|                                                                             | The bot's person | Other members | Owner and admins |
| --------------------------------------------------------------------------- | ---------------- | ------------- | ---------------- |
| See it, chat with it, read its memory and items                             | yes              | no            | yes              |
| Change, pause and delete it                                                 | yes              | no            | yes              |
| Set up connections that all bots share, such as Slack, GitHub and Linear    | no               | no            | yes              |
| Import it from another app, make it from a shared link, or share it by link | no               | no            | yes              |

- A bot belongs to whoever made it. The owner and admins see everyone's, with the picture and name of each bot's person.
  So don't tell a bot what they may not read.
- For other members a bot isn't there: not in a list, a search, a notification or an automation. Only its name is taken,
  because names are unique on the server.
- A group of bots belongs to one person too, and you can only add that person's bots. A group from before v0.1.18 keeps
  the bots it has.
- A bot can't be shared with a teammate or with everyone in a project.

Bots made with v0.1.17 belong to whoever made them. Older ones belong to the owner, because the server didn't note who
made them.

## What a bot may do

A bot can do what its person can, and no more. That stays so when the owner or an admin writes to it.

- **Projects.** It works in the projects that its person has. When they lose one, the bot's `orca` commands
  are refused there at once, and its running chats go on without it from the next message. It keeps its settings for
  that project, in case they get it back.
- **Tools.** A member gives their bot tools that have a web address, such as Notion or Sentry. Only the owner
  and admins can add one that is a command, because it runs with the server's own rights.
- **`orca` commands** that the bot runs are its person's: it sees their projects and bots, and what it starts is theirs.
- **Automations** of a bot run for its person, also those that the bot sets up itself.
- **Models, effort levels and speeds.** What a member writes to their bot, and the bot's automations, keep to
  [the limits for members](model-limits.md#who-is-limited).
- **Slack, GitHub, Linear and other connections** are shared by all bots, so the owner and admins set them up and choose
  who can write to a bot there. Somebody who may write to it gets answers from what the bot's person has.
- **Notifications** about a bot go to its person. When the owner or an admin opens somebody's bot, its mark in the side
  bar, its items and its notifications stay new for that person. Its items don't show in the owner's and admins' Activity.

## When someone is suspended or removed

Their bots stop at once: what runs is ended, automations don't start, and a message to one is refused with "This bot has
stopped". When the person is let back in, the bots go on. Bots of someone who was removed stay, so that the owner and
admins can read or delete them.

## With separate accounts, and without

With [separate accounts](separate-accounts.md#bots) each bot has an account and a folder of its own on the server, which
keep it apart from other people's files. It can't open a terminal, and does its work in a project through a chat there.

Without them, all bots run as the server's one account, like
[everything else](team-sign-in.md#what-the-shared-service-account-means-for-trust). Orca then keeps a bot to its
person's things by what the bot's commands say they are. That doesn't stop a bot that somebody tells to get around it.
