import type { TreeActionId } from '../tree-actions';

// 24-unit paths drawn at 16 px, same style as ConnectionIcon.
const PATHS: Record<TreeActionId, string> = {
  connect: 'm4 6 6 6-6 6m9 0h7',
  files: 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  rename: 'M5 7h14M5 17h8m4-2 3 3m-3 0 3-3M12 7v10',
  docker: 'M3 13h18c0 4-3 7-9 7s-9-3-9-7zM6 9h3v4H6zm4 0h3v4h-3zm4 0h3v4h-3zM10 5h3v4h-3z',
  podman: 'M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10',
  cluster: 'M6 18a5 5 0 0 1-1-10 7 7 0 0 1 13-1 5.5 5.5 0 0 1 0 11H6Z',
  containers: 'M4 4h16v16H4zM4 12h16M12 4v16',
  runtimes: 'M4 6h16M4 12h16M4 18h16',
  setupCluster: 'M12 4v16M4 12h16',
  accessHost: 'M4 3h16v8H4zM4 13h16v8H4zM7 7h1m-1 10h1',
  connectAll: 'M4 6h12M4 12h12M4 18h12m3-12 2 2-2 2m0 4 2 2-2 2',
  toggle: 'm6 9 6 6 6-6',
  none: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM6 6l12 12',
};

const svgProps = {
  width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
} as const;

export function TreeActionIcon({ id }: { id: TreeActionId }) {
  return <svg className="tree-action-icon" data-action={id} {...svgProps}><path d={PATHS[id]} /></svg>;
}

/** The fixed "…" button of a tree row. */
export function TreeMoreIcon() {
  return <svg className="tree-action-icon" data-action="more" {...svgProps}>
    <circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" />
  </svg>;
}
