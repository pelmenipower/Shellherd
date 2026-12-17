export const CONNECTION_ICONS = ['terminal', 'server', 'database', 'desktop', 'cloud', 'network', 'files'] as const;
export type ConnectionIconName = typeof CONNECTION_ICONS[number];

/** Folder icons: the default folder, every connection icon, then twelve folder-only icons. Order = order in the editor. */
export const FOLDER_ICONS = ['folder', ...CONNECTION_ICONS,
  'building', 'home', 'star', 'flask', 'factory', 'branch', 'shield', 'globe', 'users', 'tools', 'lock', 'archive'] as const;
export type FolderIconName = typeof FOLDER_ICONS[number];
export const DEFAULT_FOLDER_ICON: FolderIconName = 'folder';
/** `#RRGGBB`; the only colour form the renderer applies (editor check and tree). */
export const isHexColor = (value: string | undefined): value is string => !!value && /^#[\da-f]{6}$/i.test(value);
