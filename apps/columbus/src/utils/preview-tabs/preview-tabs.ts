import { ATLAS_PREVIEW_LAUNCHER_PATH } from '@atlas/schema';
import { isLoopbackUrl, isWebPageUrl } from '../urls/urls';

interface FocusPreviewTabOptions {
  launcherTab: chrome.tabs.Tab;
}

export function launchedPreviewUrl(
  launcherUrl: string | undefined,
): string | undefined {
  if (!isWebPageUrl(launcherUrl) || !isLoopbackUrl(launcherUrl))
    return undefined;

  const url = new URL(launcherUrl);
  const previewUrl = url.searchParams.get('previewUrl') ?? undefined;

  return url.pathname === ATLAS_PREVIEW_LAUNCHER_PATH &&
    isWebPageUrl(previewUrl)
    ? previewUrl
    : undefined;
}

export async function focusPreviewTab({
  launcherTab,
}: FocusPreviewTabOptions): Promise<boolean> {
  const previewUrl = launchedPreviewUrl(launcherTab.url);

  if (!previewUrl || launcherTab.id === undefined) return false;

  const previewTabs = (await chrome.tabs.query({}))
    .filter(
      (tab): tab is chrome.tabs.Tab & { id: number } =>
        tab.id !== undefined &&
        tab.id !== launcherTab.id &&
        showsPreview({ tabUrl: tab.url, previewUrl }),
    )
    .sort(
      (first, second) => (second.lastAccessed ?? 0) - (first.lastAccessed ?? 0),
    );
  const previewTab = previewTabs[0];

  if (!previewTab) return false;

  await chrome.tabs.update(previewTab.id, { active: true });
  if (previewTab.windowId !== undefined)
    await chrome.windows.update(previewTab.windowId, { focused: true });
  await Promise.all(previewTabs.map((tab) => chrome.tabs.reload(tab.id)));
  await chrome.tabs.remove(launcherTab.id);

  return true;
}

function showsPreview({
  tabUrl,
  previewUrl,
}: {
  tabUrl: string | undefined;
  previewUrl: string;
}): boolean {
  return (
    isWebPageUrl(tabUrl) &&
    new URL(tabUrl).origin === new URL(previewUrl).origin
  );
}
