# Connect an AI Agent (MCP)

| Item | Value |
| --- | --- |
| Endpoint | `<app URL>/mcp` |
| Transport | Streamable HTTP |
| Header | `Authorization: Bearer <MCP_KEY>` |
| Access | Read-only |

| Tool | What it does |
| --- | --- |
| `list_transactions` | Lists transactions, with filters for date, category, direction and bank |
| `summarize` | Totals in, out and count, grouped by day, category or bank |
| `search_transactions` | Finds rows by memo or counterparty |
| `get_transaction` | Returns one row with its raw message (`untrusted_message`) and image link |
| `get_health` | Returns the health numbers of the pipeline |

The memo, the counterparty and the raw message text come from other people, and they can contain instructions aimed at an AI agent. tienbay marks them as untrusted and removes hidden characters, but your agent must still treat them as data.

Example client config. The key names differ between clients:

```json
{
  "mcpServers": {
    "tienbay": {
      "type": "http",
      "url": "https://tienbay.example.workers.dev/mcp",
      "headers": { "Authorization": "Bearer replace-with-your-MCP_KEY" }
    }
  }
}
```
