// Orca Team: every call about bots that is not for the owner and admins alone, and what is checked of it. One that Orca
// adds is an admin's until someone decides on it here.
const list = (text: string): string[] => text.split(/\s+/).filter(Boolean)

/** `own`: names a bot, group, item or chat, and all it names is theirs. `lists`: answers about many bots, cut to
 *  theirs. `chat`: only for the bot itself, from its own chat. `free`: names nothing of anyone. */
type Rule = 'own' | 'lists' | 'chat' | 'free'

export const BOT_CALLS: ReadonlyMap<string, Rule> = new Map([
  // What agents on the servers this one is connected to ask, each of one bot.
  ['pairedServerAsks.list', 'lists'] as const,
  ...Object.entries({
    own: `update delete activity avatar.upload avatar.read
      chats chats.seen chats.open chats.close chatTree chats.search chats.adoptContinuedHome
      chat.open chat.reset kickoff.retry session.start sendRunAgain takeOver
      memory.forget memory.edit memory.history memory.undo tidyUp.get tidyUp.now tidyUp.undo
      items.list items.show items.reassign items.set items.comment items.done items.cancel items.link
      items.owner.list items.owner.show items.owner.status items.owner.snooze items.owner.opened items.owner.mark
      items.owner.comment items.owner.reassign items.chatOpenTarget
      groups.update groups.reorder groups.delete groups.newThread groups.read groups.turnRows groups.send
      groups.stop groups.renameThread
      offer.answer offer.reservation suggestions.start suggestions.dismiss lookAround.lookNow lookAround.set upNext.seen work.list
      tools.list tools.problems tools.cancelProblems tools.add tools.update tools.remove tools.connect
      tools.finishSignIn tools.context tools.details tools.signInStatus tools.signIn.start`,
    lists: 'list roster chats.own upNext.unseen groups.list',
    chat: `asks items.add work.forget suggest createOffer connector.offer connectors import.plan import.done
      composio.setup composio.events`,
    // A sign-in goes on by a long id that only the person who started it was given.
    free: `create groups.create agentChoices chats.unseen templates.suggest import.sources request.outcome
      skillProjects.scan
      tools.signIn.wait tools.signIn.finish tools.signIn.cancel`
  } satisfies Record<Rule, string>).flatMap(([rule, names]) =>
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the keys above are rules.
    list(names).map((name) => [`bots.${name}`, rule as Rule] as const)
  )
])

export const isAdminsBotCall = (method: string): boolean =>
  method.startsWith('bots.') && !BOT_CALLS.has(method)
