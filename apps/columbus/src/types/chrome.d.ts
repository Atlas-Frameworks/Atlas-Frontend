export {};

declare global {
  namespace chrome {
    namespace tabs {
      interface Tab {
        active?: boolean;
        id?: number;
        lastAccessed?: number;
        url?: string;
        windowId?: number;
      }
      interface TabChangeInfo {
        status?: 'loading' | 'complete';
        url?: string;
      }
      function query(queryInfo: {
        active?: boolean;
        currentWindow?: boolean;
      }): Promise<Tab[]>;
      function reload(tabId: number): Promise<void>;
      function sendMessage(tabId: number, message: unknown): Promise<unknown>;
      function remove(tabId: number): Promise<void>;
      function update(
        tabId: number,
        properties: { url: string } | { active: boolean },
      ): Promise<Tab>;
      namespace onUpdated {
        function addListener(
          listener: (
            tabId: number,
            changeInfo: TabChangeInfo,
            tab: Tab,
          ) => void,
        ): void;
      }
      namespace onRemoved {
        function addListener(listener: (tabId: number) => void): void;
      }
    }
    namespace windows {
      function update(
        windowId: number,
        properties: { focused: boolean },
      ): Promise<unknown>;
    }
    namespace scripting {
      interface InjectionResult<T> {
        result?: T;
      }
      function executeScript<Args extends unknown[], Result>(options: {
        target: { tabId: number };
        world?: 'MAIN';
        func: (...args: Args) => Result | Promise<Result>;
        args: Args;
      }): Promise<Array<InjectionResult<Awaited<Result>>>>;
    }
    namespace storage.local {
      function get(key: string): Promise<Record<string, unknown>>;
      function remove(key: string): Promise<void>;
      function set(items: Record<string, unknown>): Promise<void>;
    }
    namespace storage.session {
      function get(key: string): Promise<Record<string, unknown>>;
      function remove(key: string): Promise<void>;
      function set(items: Record<string, unknown>): Promise<void>;
    }
    namespace action {
      function getBadgeText(details: { tabId?: number }): Promise<string>;
      function setIcon(details: {
        path: Record<string, string>;
        tabId?: number;
      }): Promise<void>;
      function setBadgeBackgroundColor(details: {
        tabId?: number;
        color: string;
      }): Promise<void>;
      const setBadgeTextColor:
        undefined | ((details: { color: string }) => Promise<void>);
      function setBadgeText(details: {
        text: string;
        tabId?: number;
      }): Promise<void>;
    }
    namespace runtime.onInstalled {
      function addListener(listener: () => void): void;
    }
    namespace runtime {
      function sendMessage(message: unknown): Promise<unknown>;
    }
    namespace runtime.onMessage {
      function addListener(
        listener: (
          message: unknown,
          sender: { tab?: tabs.Tab; url?: string },
          sendResponse: (response: unknown) => void,
        ) => void | boolean,
      ): void;
    }
  }
}
