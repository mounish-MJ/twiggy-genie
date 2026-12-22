import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { tools } from './commerce.js'
import { Fault, save } from './store.js'

function registry(user, commit) {
  const mcp = new McpServer({ name: 'twiggy', version: '1.0.0' })
  for (const [name, t] of Object.entries(tools)) {
    mcp.registerTool(
      name,
      {
        description: t.description,
        inputSchema: t.input,
        outputSchema: t.output,
        annotations: { readOnlyHint: !t.write },
      },
      async (args) => {
        try {
          const result = t.output.parse(t.run(user, args))
          if (t.write) await commit()
          return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
        } catch (e) {
          if (!(e instanceof Fault)) console.error('Tool failed', name, e.name)
          return {
            isError: true,
            content: [
              { type: 'text', text: e instanceof Fault ? e.message : 'Could not complete tool call.' },
            ],
          }
        }
      },
    )
  }
  return mcp
}
export async function remote(req, res) {
  const server = registry(req.account.user, () => save(req.account))
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  res.on('close', () => server.close())
  await server.connect(transport)
  await transport.handleRequest(req, res, req.body)
}
// Local SDK client uses the identical registry. The whole chat turn is committed together.
export async function withTools(user, trace, run) {
  const server = registry(user, async () => {})
  const client = new Client({ name: 'genie', version: '1.0.0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  await client.connect(b)
  try {
    return await run(async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args })
      const data = result.structuredContent
      trace({
        name,
        args: name === 'place_order' ? {} : args,
        ok: !result.isError,
        summary: result.isError
          ? result.content[0].text
          : data.restaurants
            ? data.restaurants.length + ' restaurants'
            : data.dishes
              ? data.dishes.length + ' dishes'
              : data.order?.status || '₹' + data.total,
      })
      if (result.isError) throw new Fault(result.content[0].text)
      return data
    })
  } finally {
    await client.close()
    await server.close()
  }
}
