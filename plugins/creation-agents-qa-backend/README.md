# creation-agents-qa

This plugin backend was templated using the Backstage CLI. You should replace this text with a description of your plugin backend.

## Installation

This plugin is installed via the `@internal/backstage-plugin-creation-agents-qa-backend` package. To install it to your backend package, run the following command:

```bash
# From your root directory
yarn --cwd packages/backend add @internal/backstage-plugin-creation-agents-qa-backend
```

Then add the plugin to your backend in `packages/backend/src/index.ts`:

```ts
const backend = createBackend();
// ...
backend.add(import('@internal/backstage-plugin-creation-agents-qa-backend'));
```

## Development

This plugin backend can be started in a standalone mode from directly in this
package with `yarn start`. It is a limited setup that is most convenient when
developing the plugin backend itself.

If you want to run the entire project, including the frontend, run `yarn start` from the root directory.

## A2A chat

`POST /chat` accepts `agentUrl`, `contextId`, `text`, optional `taskId`, and optional
`history` entries containing `sender` (`user` or `agent`) and `text`.

New tasks include the previous conversation as context because the agent server
starts a fresh model conversation per task. Pending external-action approvals
must instead resume the returned `taskId` with the original `contextId` and the
user's reply alone. Approval is never sent automatically.
The current message is limited to 8,000 characters, and serialized history to
64 KB; oversized requests return an error rather than silently losing context.
The A2A server must support up to 75,000 characters in the combined prompt.

Successful responses are SSE streams proxied incrementally from the agent's
`/v1/message:stream` endpoint. Task snapshots, status updates and artifact updates
retain their original A2A format and identifiers. Compression and proxy buffering
are disabled for this response.

The frontend preserves intermediate messages, so a publication confirmation and
its Azure link remain visible even if a later message reports a saved file.
`INPUT_REQUIRED` closes the stream and lets the user reply to the same task.
Disconnecting the stream does not cancel the agent's task or approve any action.

HTTP, network and invalid-content-type failures before streaming starts return
HTTP 502 with `error.message`. Interrupted streams are logged; the frontend
reports incomplete streams without retrying a publication. Saving a workspace
file is not confirmation that an Azure DevOps comment was published.
