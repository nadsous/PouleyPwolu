# Using PouleyPwolu from an AI assistant (MCP)

[Français](mcp.md)

From the Gecko 0.3.2 release for Windows, PouleyPwolu ships an [MCP server over stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The AI client launches it with Node.js 22.4 or later. Everyday browsing starts no MCP service and does not need Node.js. This page covers the first connection with Codex and Claude Code; the [French guide](mcp.md) is the full reference.

The MCP session uses a **separate profile** from your everyday browsing: your main tabs, history, and sign-ins are not shared with the assistant by default.

## Configuration

In a client that accepts the `mcpServers` key, add the following entry, replacing the path with the file located next to `pouleypwolu.exe` in your installation or extracted ZIP:

```json
{
  "mcpServers": {
    "pouleypwolu": {
      "command": "node",
      "args": ["C:/Applications/PouleyPwolu/pouleypwolu-mcp.mjs"]
    }
  }
}
```

In a client that asks for the fields separately, choose the stdio transport, the `node` command, and the absolute path of the script as the only argument.

From the browser folder, you can also generate the configuration or do a one-off read without an MCP client:

```powershell
node .\pouleypwolu-mcp.mjs --config
node .\pouleypwolu-mcp.mjs --visible --profile recherche --config
node .\pouleypwolu-mcp.mjs --read https://example.com/
```

## First connection with Codex

1. Make sure Node.js 22.4 or later is on your `PATH` (`node --version`).
2. Register the server, replacing the path with your installation folder:

   ```powershell
   codex mcp add pouleypwolu -- node "C:\Applications\PouleyPwolu\pouleypwolu-mcp.mjs" --client codex
   ```

3. Restart Codex so it picks up the new server.
4. Ask Codex to open a page in PouleyPwolu. A browser window using the separate MCP profile should respond.

## First connection with Claude Code

1. Make sure Node.js 22.4 or later is on your `PATH` (`node --version`).
2. Register the server, replacing the path with your installation folder:

   ```powershell
   claude mcp add --scope user --transport stdio pouleypwolu -- node "C:\Applications\PouleyPwolu\pouleypwolu-mcp.mjs" --client claude
   ```

3. Restart Claude Code and run `/mcp` to check that `pouleypwolu` is connected.
4. Ask Claude to open a page in PouleyPwolu to confirm the connection works end to end.

## A first task to try

A small read-only task is a good smoke test:

> Open https://example.com/ in PouleyPwolu and tell me the page title.

Then try a simple interaction, such as following a link or filling a search box on a site you are comfortable sharing with the assistant.

## Available tools

The server exposes tools to navigate and go back or forward, read the page and its links and elements, search within a page, click, type, press keys, scroll, take screenshots, inspect network activity, and manage tabs and windows in the MCP profile. Ask your assistant to list the server's tools for the exact set your version provides, and see the [French guide](mcp.md) for the full reference.

> **Note:** not every tool has been tested with every client. If a tool misbehaves in Codex or Claude Code, please [file an issue](https://github.com/nadsous/PouleyPwolu/issues/new/choose) with the client name, the tool name, and what happened.

## Troubleshooting

- **The server does not show up in the client.** Check that the script path points to the `pouleypwolu-mcp.mjs` file next to `pouleypwolu.exe`, confirm `node --version` reports 22.4 or later, and fully restart the client after changing its configuration.
- **The browser window does not open.** Start PouleyPwolu manually once to make sure it runs, then reconnect from the client. Adding `--visible` to the generated configuration can help you see what the MCP session is doing.
- **The assistant is not signed in to a site.** That is expected: the MCP profile is separate from your everyday profile. Sign in inside the MCP window only if a task needs it, and only on sites you trust with the assistant.
- **Clicks or typing miss their target.** Ask the assistant to read the page again before acting; the page may have changed since the last read.
- **The connection drops.** Restart the client first: the client launches the MCP server, so a fresh client session starts a fresh server.

## Privacy

- Automation stays in the separate MCP profile; your main tabs, history, and sessions are not exposed by default.
- Page content the assistant reads is processed by that assistant's provider under its own terms. Avoid asking it to open sensitive pages you do not want it to see.

For the complete reference, see the [French MCP guide](mcp.md). Help keeping both versions in sync is welcome — see [CONTRIBUTING.md](../CONTRIBUTING.md#english).
