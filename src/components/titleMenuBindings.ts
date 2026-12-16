import type { useMenuCommands } from './useCommandShortcuts';
import type { useTitleBarMenus } from './useTitleBarMenus';

export type TitleMenuBindings = Pick<ReturnType<typeof useTitleBarMenus>, 'openMenu' | 'setOpenMenu'> & {
  bindCommand: ReturnType<typeof useMenuCommands>;
};
