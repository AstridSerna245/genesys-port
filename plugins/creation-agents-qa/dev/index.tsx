import { createDevApp } from '@backstage/dev-utils';
import { creationAgentsQaPlugin, CreationAgentsQaPage } from '../src/plugin';

createDevApp()
  .registerPlugin(creationAgentsQaPlugin)
  .addPage({
    element: <CreationAgentsQaPage />,
    title: 'Root Page',
    path: '/creation-agents-qa',
  })
  .render();
