import { creationAgentsQaPlugin } from './plugin';

describe('creation-agents-qa', () => {
  it('should export plugin', () => {
    expect(creationAgentsQaPlugin).toBeDefined();
  });
});
