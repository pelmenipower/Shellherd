import { isHexColor, type FolderIconName } from '../../../shared/vault/appearance';
import { t } from '../i18n';
import { CONNECTION_ICON_PATHS } from './ConnectionIcon';

const FOLDER_ICON_LABEL_KEYS = {
  folder: 'app:icons.folder', terminal: 'app:icons.terminal', server: 'app:icons.server', database: 'app:icons.database',
  desktop: 'app:icons.desktop', cloud: 'app:icons.cloud', network: 'app:icons.network', files: 'app:icons.files',
  building: 'app:icons.building', home: 'app:icons.home', star: 'app:icons.star', flask: 'app:icons.flask',
  factory: 'app:icons.factory', branch: 'app:icons.branch', shield: 'app:icons.shield', globe: 'app:icons.globe',
  users: 'app:icons.users', tools: 'app:icons.tools', lock: 'app:icons.lock', archive: 'app:icons.archive',
} as const satisfies Record<FolderIconName, string>;
/** Label of a folder icon in the current UI language. */
export const folderIconLabel = (icon: FolderIconName): string => t(FOLDER_ICON_LABEL_KEYS[icon]);

export const FOLDER_ICON_PATHS: Record<FolderIconName, string> = {
  folder: 'M3 7V5h7l2 2h9v13H3V7Z',
  ...CONNECTION_ICON_PATHS,
  building: 'M4 21V3h10v18M14 9h6v12M7 7h1m3 0h1M7 11h1m3 0h1M7 15h1m3 0h1M17 13h1m-1 4h1M3 21h18',
  home: 'm3 11 9-8 9 8v10h-6v-6H9v6H3z',
  star: 'm12 3 2.8 5.9 6.2.8-4.5 4.4 1.1 6.4L12 17.4l-5.6 3.1 1.1-6.4L3 9.7l6.2-.8z',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7 15h10',
  factory: 'M3 21V9l5 4V9l5 4V9l5 4V4h3v17H3z',
  branch: 'M6 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 7v10M18 9c0 4-12 3-12 8',
  shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0-2-5M21 20a6 6 0 0 0-5-6',
  tools: 'm4 20 7-7m3-9a5 5 0 0 0-5 7l4 4a5 5 0 0 0 7-5l-4 2-4-4z',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  archive: 'M3 4h18v4H3zM4 8v12h16V8M10 12h4',
};
export function FolderIcon({ icon = 'folder', color }: { icon?: FolderIconName; color?: string }) {
  return <svg className="connection-icon" data-icon={icon} width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={isHexColor(color) ? { color } : undefined} aria-hidden="true">
    <path d={FOLDER_ICON_PATHS[icon] ?? FOLDER_ICON_PATHS.folder} />
  </svg>;
}
