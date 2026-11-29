import { hapTasks } from '@ohos/hvigor-ohos-plugin';
import type { HvigorNode } from '@ohos/hvigor';
import { syncSharedAssets } from '../sync-shared-assets.cjs';

export default {
  system: hapTasks,
  plugins: [{
    pluginId: 'typair-shared-assets',
    apply(node: HvigorNode) {
      const directory = node.getNodeDir() as string | { getPath(): string };
      syncSharedAssets(typeof directory === 'string' ? directory : directory.getPath());
    }
  }]
};
