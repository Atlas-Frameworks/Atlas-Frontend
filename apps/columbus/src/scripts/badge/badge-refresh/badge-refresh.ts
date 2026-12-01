import type { BadgeState } from '../../../utils/messages/messages';

interface BadgeRefreshDependencies {
  readBadgeState: () => Promise<BadgeState>;
  publishBadgeState: (badgeState: BadgeState) => Promise<void>;
}

export function createBadgeRefresher({
  readBadgeState,
  publishBadgeState,
}: BadgeRefreshDependencies): () => Promise<void> {
  let refreshQueued = false;
  let activeRefresh: Promise<void> | undefined;

  async function drainRefreshQueue(): Promise<void> {
    while (refreshQueued) {
      refreshQueued = false;
      try {
        await publishBadgeState(await readBadgeState());
      } catch {
        continue;
      }
    }
  }

  function refresh(): Promise<void> {
    refreshQueued = true;
    if (!activeRefresh) {
      activeRefresh = drainRefreshQueue().finally(() => {
        activeRefresh = undefined;
        if (refreshQueued) void refresh();
      });
    }
    return activeRefresh;
  }

  return refresh;
}
