// Stands in for the AI model, so that the real Claude Code can work in a chat without an account.
// A prompt with "RUN: <command>" becomes a real call of its shell tool; whatever the tool gives back is
// answered as "DONE <result>". Runs inside the server's container: node scripted-model.mjs <port>
import { createServer } from 'node:http'

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : (content ?? []).map((part) => (part.type === 'text' ? part.text : '')).join('\n')

function answerTo(messages) {
  const last = messages.findLast((message) => message.role === 'user')
  const result = Array.isArray(last?.content)
    ? last.content.findLast((part) => part.type === 'tool_result')
    : undefined
  if (result) {
    return { text: `DONE ${textOf(result.content)}` }
  }
  const command = [...textOf(last?.content).matchAll(/^RUN: (.+)$/gm)].at(-1)?.[1]
  return command ? { command } : { text: `DONE ${textOf(last?.content)}` }
}

function contentOf({ command, text }) {
  return command
    ? { type: 'tool_use', id: `toolu_${Date.now()}`, name: 'Bash', input: { command } }
    : { type: 'text', text }
}

function stream(response, message, content) {
  response.setHeader('content-type', 'text/event-stream')
  const send = (type, data) =>
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
  const tool = content.type === 'tool_use'
  send('message_start', { message: { ...message, content: [], stop_reason: null } })
  send('content_block_start', {
    index: 0,
    content_block: tool ? { ...content, input: {} } : { type: 'text', text: '' }
  })
  send('content_block_delta', {
    index: 0,
    delta: tool
      ? { type: 'input_json_delta', partial_json: JSON.stringify(content.input) }
      : { type: 'text_delta', text: content.text }
  })
  send('content_block_stop', { index: 0 })
  send('message_delta', {
    delta: { stop_reason: message.stop_reason, stop_sequence: null },
    usage: { output_tokens: 1 }
  })
  send('message_stop', {})
  response.end()
}

createServer(async (request, response) => {
  let body = ''
  for await (const chunk of request) {
    body += chunk
  }
  const asked = body ? JSON.parse(body) : {}
  response.setHeader('content-type', 'application/json')
  if (request.url.includes('count_tokens')) {
    response.end('{"input_tokens":10}')
    return
  }
  if (request.method !== 'POST') {
    response.end('{"data":[]}')
    return
  }
  const answer = answerTo(asked.messages ?? [])
  // Side requests, such as one for a title, come without the tools.
  const canRun = (asked.tools ?? []).some((tool) => tool.name === 'Bash')
  const content = contentOf(answer.command && !canRun ? { text: 'A title' } : answer)
  const message = {
    id: `msg_${Date.now()}`,
    type: 'message',
    role: 'assistant',
    model: asked.model,
    stop_reason: content.type === 'tool_use' ? 'tool_use' : 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 }
  }
  if (asked.stream) {
    stream(response, message, content)
  } else {
    response.end(JSON.stringify({ ...message, content: [content] }))
  }
}).listen(Number(process.argv[2]), '127.0.0.1')
