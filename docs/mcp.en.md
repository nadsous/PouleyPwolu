# Using PouleyPwolu from an AI assistant (MCP)

[Français](mcp.md)

From the Gecko 0.3.2 release for Windows, PouleyPwolu ships an [MCP server over stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). The AI client launches it with Node.js 22.4 or later. Everyday browsing starts no MCP service and does not need Node.js. This page covers the first connection with Codex and Claude Code; the [French guide](mcp.md) is the full reference.

The MCP session uses a **separate profile** from your everyday browsing: your main tabs, history, and sign-ins are not shared with the assistant by default. Sharing a project brief is a separate, explicit step: see [Sharing a brief](#sharing-a-brief).

## Before you start

- Install PouleyPwolu (Gecko 0.3.2 or later) and note the folder that contains `pouleypwolu.exe`. The `pouleypwolu-mcp.mjs` script sits next to it; a standard installation places it at `%LOCALAPPDATA%\PouleyPwolu\Navigateur\pouleypwolu-mcp.mjs`.
- Install Node.js 22.4 or later and make sure `node` is on your `PATH` (`node --version`).
- In PouleyPwolu, open **Nouvel onglet → Projets IA** (new tab, then AI projects) and expand **Connecter un agent** (connect an agent). It shows the exact commands for your installation: prefer those over the examples below if the paths differ.
- Check that the script runs on its own. This prints a ready-to-paste `mcpServers` configuration and does not open the browser:

  ```powershell
  $script = Join-Path $env:LOCALAPPDATA "PouleyPwolu\Navigateur\pouleypwolu-mcp.mjs"
  node $script --config
  ```

By default the session runs in the background, with no window shown, and clicking and typing are not available. These options, added after the script path, change that:

- `--visible` shows the browser window, with pause and stop controls. Reading stays available.
- `--interact` shows the window and adds clicking and typing (`browser_click`, `browser_fill`). Each click or entry must be authorized in the browser banner, within 30 seconds; without an answer, or if you refuse, the assistant receives an error. An authorization covers one attempt only.
- `--profile name` shows the window and keeps the profile between sessions. Without it, the profile is temporary and is deleted when the session closes normally.

## Codex

In PowerShell, set `$script` to your installation (the standard path is shown), then register the server:

```powershell
$script = Join-Path $env:LOCALAPPDATA "PouleyPwolu\Navigateur\pouleypwolu-mcp.mjs"
codex mcp add pouleypwolu -- node $script --client codex
```

Add `--visible` or `--interact` after `--client codex` if you want to see the window or allow clicking and typing. Start a new Codex session so it picks up the new server, then ask it to list its tools: `browser_navigate`, `browser_read`, and the other `browser_*` tools should appear.

## Claude Code

In PowerShell, with the same `$script` variable:

```powershell
$script = Join-Path $env:LOCALAPPDATA "PouleyPwolu\Navigateur\pouleypwolu-mcp.mjs"
claude mcp add --scope user pouleypwolu -- node $script --client claude
```

Add `--visible` or `--interact` after `--client claude` if you want to see the window or allow clicking and typing. Start a new Claude Code session, then run `/mcp` to confirm the `pouleypwolu` server is connected.

## Configuration

In a client that accepts the `mcpServers` key, add the following entry, replacing the path with the file's location on your computer (standard installation shown):

```json
{
  "mcpServers": {
    "pouleypwolu": {
      "command": "node",
      "args": [
        "C:\\Users\\you\\AppData\\Local\\PouleyPwolu\\Navigateur\\pouleypwolu-mcp.mjs",
        "--client",
        "codex"
      ]
    }
  }
}
```

Use `--client claude` instead for Claude Code. Add `"--visible"` or `"--interact"` to `args` if you want to see the window or allow clicking and typing; without them the session stays in the background and read-only. Restart the client after editing the configuration.

## First task

Ask the assistant to open a page and summarize it, for example: "Open https://example.com with PouleyPwolu and tell me what the page says." By default no window appears: the session runs in the background and the assistant reads the page for you. If you added `--visible`, a browser window with pause and stop controls should respond; if you added `--interact`, clicking and typing are also available, each action to be authorized in the banner within 30 seconds.

A good second test is a small task on a public page, such as reading the headlines of a news site. Following a link or filling a search box needs `--interact`: without it, the click and typing tools are unavailable and the assistant can only navigate and read.

## Sharing a brief

The separate profile means the assistant does not see your everyday browsing. The `--client codex` and `--client claude` options serve a different purpose: explicitly sharing one project brief (a "fiche") from **Projets IA**, which works quite differently.

1. In PouleyPwolu, open a new tab and go to **Projets IA**.
2. Choose a brief and check its notes: they are what will be shared.
3. Choose **Partager 1 h** (share for one hour) for the client you want, Codex or Claude Code. The assistant reads the brief with `browser_project`.

Only that brief is shared: neither the previous answer nor your other projects. A new share replaces the previous one for that client.

- **Expiry:** the server refuses the share after one hour, and the browser cleans it up at expiry or at the next startup.
- **Revocation:** **Révoquer le partage** (revoke the share) deletes the shared copy, but it does not recall what the assistant has already read. Deleting the project is independent and does not revoke an ongoing share.
- **Privacy limits:** the share is a plain-text file in `%LOCALAPPDATA%\PouleyPwolu\Partages`, readable by programs running under the same Windows account. `--client` only chooses a local location; it does not authenticate the software that reads it. A page can also display private data in its text, titles, or addresses, and the client may transmit what it reads to its provider: check the brief's notes before sharing.

## Removing the connector

To undo the setup and unregister the server:

```powershell
codex mcp remove pouleypwolu
claude mcp remove --scope user pouleypwolu
```

Run the command for each client you registered it with. Removing the connector does not delete the separate MCP profile or any shared brief copy; revoke a share from **Projets IA** if one is still active.

## Available tools

| Tool | What it does |
|---|---|
| `browser_navigate` | Opens an HTTP(S) URL and tries to read the page. |
| `browser_read` | Reads up to 12,000 characters of page text. |
| `browser_links` | Lists up to 60 links from the page. |
| `browser_find` | Searches the page text and returns up to five excerpts. |
| `browser_snapshot` | Lists up to 100 controls and their references, without field values. |
| `browser_click`, `browser_fill` | Clicks or types, using a reference from the last snapshot. Requires `--interact` and your approval. |
| `browser_tabs`, `browser_select` | Lists the session's web tabs, or switches to one. |
| `browser_new_tab`, `browser_close_tab` | Opens a tab. Closing a single tab only works in the temporary, windowless mode. |
| `browser_back`, `browser_forward` | Moves through the tab's history. |
| `browser_project` | Reads the brief shared for this client. Requires `--client` (see [Sharing a brief](#sharing-a-brief)). |
| `browser_close` | Closes the session. The next navigation starts a new one. |

Not every tool has been exercised with every client; if one behaves unexpectedly, say which client and version you used when reporting it.

## Checking the site you are building

Add `--dev http://localhost:3000` (repeatable, origin only) to let the assistant inspect that site. In **Connecter un agent**, fill in **Ton site en développement** to add it to the copied command. Without it, the tool list does not change.

| Tool | What it does |
|---|---|
| `browser_console` | Recent page errors and warnings. |
| `browser_network` | Recent requests: method, address, status, duration. |
| `browser_screenshot` | JPEG of the visible area, up to 3 MB. |
| `browser_viewport` | Resizes the page, for example 390 × 844. |

The origin is checked before and after each call; other sites, sign-in and payment pages are refused. Headers, cookies and bodies are never read, and query values are removed. Requests to other domains only show the domain and status. A screenshot shows everything visible, including filled-in fields and frames from other sites. This content is sent to your AI provider, and console text comes from the page: treat it as untrusted.

## Troubleshooting

- **The server does not start:** check `node --version` (22.4+) and that the script path exists. Run the script with `--config` in a terminal to see the error directly.
- **The client does not see the tools:** start a new session after registering the server, and check the name is `pouleypwolu` in the client's MCP list.
- **No window appears, or clicking and typing are unavailable:** that is the default. Add `--visible` to show the window, or `--interact` to also allow clicking and typing, then restart the client session.
- **A page asks you to sign in:** the MCP profile is separate, so sign-ins from your everyday browsing are not reused. Use a named profile (`--profile name`), choose **Mettre en pause** (pause) in the browser and wait for the pause banner, then sign in yourself. Leave the sensitive page before resuming. Never paste a password, one-time code or token into the conversation, and only sign in to accounts whose content the assistant may read.
- **The brief is not readable:** check that you shared it for the right client and that the one-hour share has not expired or been revoked.

## Privacy

The assistant can read whatever the MCP session displays, and the client may transmit that content to its provider. Keep the separate profile for tasks you are comfortable sharing, and prefer public pages for your first tests. See also [Contributing in English](../CONTRIBUTING.md#english).
