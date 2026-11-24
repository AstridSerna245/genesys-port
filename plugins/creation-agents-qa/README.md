# creation-agents-qa

Welcome to the creation-agents-qa plugin!

_This plugin was created through the Backstage CLI_

## Getting started

Your plugin has been added to the example app in this repository, meaning you'll be able to access it by running `yarn start` in the root directory, and then navigating to [/creation-agents-qa](http://localhost:3000/creation-agents-qa).

You can also serve the plugin in isolation by running `yarn start` in the plugin directory.
This method of serving the plugin provides quicker iteration speed and a faster startup and hot reloads.
It is only meant for local development, and the setup for it can be found inside the [/dev](./dev) directory.

Frontend route references are defined in `src/routes.ts`. Express HTTP handlers
belong to `creation-agents-qa-backend` and must not be imported by the frontend.

Chat responses are read as SSE streams. Intermediate agent messages are appended,
not replaced by the final artifact, so publication confirmations and links remain
visible. The next turn includes this conversation history. A pending approval
retains its task identifier and requires an explicit user response.
Agent responses support GitHub-flavored Markdown, including tables and code
blocks. When the A2A server marks progress as `tool-call`, the chat displays it
as an operation rather than as an agent response.

The agent selector shows the selected agent's description and available tags.
Switching agents starts a new conversation and clears the displayed history and
pending task from the interface; it does not cancel the task on the agent server.
Conversation identifiers are generated internally and are not displayed.
