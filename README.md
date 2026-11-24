# [Backstage](https://backstage.io)

This is your newly scaffolded Backstage App, Good Luck!

To start the app, run:

```sh
yarn install
yarn start
```

Use Node.js 22 and the project's Yarn 4.4.1. On Windows, use `yarn.cmd`
if PowerShell blocks the Yarn script.

If `yarn.cmd` is not available, run the bundled Yarn directly with Node.js 22
from the repository root, without installing Yarn globally:

```powershell
npm.cmd exec --yes --package=node@22 -- node .yarn\releases\yarn-4.4.1.cjs start
```

Backstage dependencies use `backstage:^` with the official Yarn plugin.
The `@backstage/*` entries in the root `package.json` resolutions pin installed
packages to the official 1.48.0 release manifest, including transitive packages.
The plugin alone allows newer versions through caret ranges; the exact resolutions
prevent incompatible experimental APIs from mixed releases. Keep the plugin and
`yarn.lock` in version control.

To update Backstage, use `yarn backstage-cli versions:bump --release <version>`
and update the Backstage resolutions to match that release's
[official manifest](https://versions.backstage.io/v1/releases/1.48.0/manifest.json)
before installing. Do not upgrade individual Backstage packages independently.
