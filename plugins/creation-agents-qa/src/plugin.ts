import {
  createPlugin,
  createRoutableExtension,
} from '@backstage/core-plugin-api';

import { rootRouteRef } from './routes';

export const creationAgentsQaPlugin = createPlugin({
  id: 'creation-agents-qa',
  routes: {
    root: rootRouteRef,
  },
});

export const CreationAgentsQaPage = creationAgentsQaPlugin.provide(
  createRoutableExtension({
    name: 'CreationAgentsQaPage',
    component: () =>
      import('./components/ExampleComponent').then(m => m.ExampleComponent),
    mountPoint: rootRouteRef,
  }),
);
