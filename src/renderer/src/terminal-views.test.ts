import { afterEach, describe, expect, it } from 'vitest';
import { i18n } from './i18n';
import type { ConnectionNode } from '../../shared/vault/types';
import type { TerminalTab } from './terminal-tabs';
import { toTerminalConnection } from './terminal-tabs';
import { panes, splitPane } from './terminal-layout';
import { activeView, addView, closeView, fromWorkspaceViews, initialViews, insertView, moveTabToView, moveView, nextViewName, paneToView, remapLayout, removeView, renameView, restoreViews, savedViews, syncViews, toWorkspaceViews, viewTabIds, workspaceSummary } from './terminal-views';

const connection = { id: 'server', name: 'Server', protocol: 'ssh' as const, address: 'h:22' };
const tab = (id: string): TerminalTab => ({ id, connection, ordinal: 1, status: 'connected' });
const tabIds = (layout: ReturnType<typeof activeView>['layout']) => panes(layout).flatMap(pane => pane.tabIds);

describe('terminal views', () => {
  it('puts new tabs into the active view only', () => {
    let state = syncViews(initialViews(), [tab('a')], 'a', 'root');
    state = addView(state, 'second');
    state = syncViews(state, [tab('a'), tab('b')], 'b', 'root');
    expect(tabIds(state.views[0].layout)).toEqual(['a']);
    expect(tabIds(state.views[1].layout)).toEqual(['b']);
    expect(state.activeViewId).toBe('second');
  });

  it('switches to the view of a selected tab and drops closed tabs everywhere', () => {
    let state = syncViews(initialViews(), [tab('a')], 'a', 'root');
    state = syncViews(addView(state, 'second'), [tab('a'), tab('b')], 'b', 'root');
    expect(syncViews(state, [tab('a'), tab('b')], 'a', 'root').activeViewId).toBe('view-1');
    expect(tabIds(syncViews(state, [tab('b')], 'b', 'root').views[0].layout)).toEqual([]);
  });

  it('moves a tab into another view and lifts a pane into a new view without losing tabs', () => {
    let state = syncViews(initialViews(), [tab('a'), tab('b')], 'b', 'root');
    const view = activeView(state);
    state = { ...state, views: [{ ...view, layout: splitPane(view.layout, 'root', 'horizontal', 'split') }] };
    const lifted = paneToView(state, 'split-pane', 'lifted');
    expect(lifted.views).toHaveLength(2);
    expect(tabIds(lifted.views[0].layout)).toEqual(['a']);
    expect(tabIds(lifted.views[1].layout)).toEqual(['b']);
    expect(lifted.activeViewId).toBe('lifted');
    const moved = moveTabToView(lifted, 'a', 'lifted');
    expect(tabIds(moved.views[1].layout).sort()).toEqual(['a', 'b']);
    expect(tabIds(moved.views[0].layout)).toEqual([]);
  });

  it('closing a view hands its tabs to the neighbour; the last view stays', () => {
    let state = syncViews(initialViews(), [tab('a')], 'a', 'root');
    state = syncViews(addView(state, 'second'), [tab('a'), tab('b')], 'b', 'root');
    const closed = closeView(state, 'second');
    expect(closed.views.map(view => view.id)).toEqual(['view-1']);
    expect(tabIds(closed.views[0].layout)).toEqual(['a', 'b']);
    expect(closeView(closed, 'view-1')).toBe(closed);
    expect(renameView(closed, 'view-1', '  Server  ').views[0].name).toBe('Server');
    expect(renameView(closed, 'view-1', ' ')).toBe(closed);
  });

  it('round-trips views through a workspace with fresh IDs and shared ordinals', () => {
    const node: ConnectionNode = { id: 'server', type: 'connection', protocol: 'ssh', name: 'Server', host: 'h', port: 22, authentication: { method: 'agent' }, tags: [] };
    let state = syncViews(initialViews(), [tab('a')], 'a', 'root');
    state = renameView(syncViews(addView(state, 'second'), [tab('a'), tab('b')], 'b', 'root'), 'second', 'Datenbanken');
    let next = 0;
    const restored = restoreViews(savedViews(state, [tab('a'), tab('b')]), () => node, () => `id-${++next}`);
    expect(restored.state.views.map(view => view.name)).toEqual(['Ansicht 1', 'Datenbanken']);
    expect(restored.tabs.map(item => item.ordinal)).toEqual([1, 2]);
    expect(() => restoreViews(Array(17).fill({ name: 'x', layout: { type: 'pane', connectionIds: ['server'] } }), () => node, () => `id-${++next}`)).toThrow('16 Sessions');
  });

  it('inserts a received view, replacing an empty sole view, and removes sent views', () => {
    const empty = initialViews();
    const layout = { type: 'pane' as const, id: 'root', tabIds: ['x'], activeTabId: 'x' };
    const inserted = insertView(empty, 'in', 'Remote', layout);
    expect(inserted.views.map(view => view.id)).toEqual(['in']);
    const second = insertView(inserted, 'in2', 'Second', layout);
    expect(second.views.map(view => view.id)).toEqual(['in', 'in2']);
    expect(second.activeViewId).toBe('in2');
    expect(removeView(second, 'in2')).toEqual({ views: [second.views[0]], activeViewId: 'in' });
    expect(tabIds(removeView(inserted, 'in').views[0].layout)).toEqual([]);
    expect(moveView(second, 'in2', 'in').views.map(view => view.id)).toEqual(['in2', 'in']);
    expect(moveView(second, 'in2', 'missing')).toBe(second);
  });

  it('remaps tab keys of another window and keeps the split structure', () => {
    const layout = { type: 'split' as const, id: 's', direction: 'horizontal' as const, ratio: 0.3,
      first: { type: 'pane' as const, id: 'a', tabIds: ['k1', 'gone'], activeTabId: 'gone' },
      second: { type: 'pane' as const, id: 'b', tabIds: ['k2'], activeTabId: 'k2' } };
    const remapped = remapLayout(layout, new Map([['k1', 'n1'], ['k2', 'n2']]));
    expect(remapped).toEqual({ ...layout, first: { type: 'pane', id: 'a', tabIds: ['n1'], activeTabId: 'n1' }, second: { type: 'pane', id: 'b', tabIds: ['n2'], activeTabId: 'n2' } });
  });

  it('saves several views with all their tabs into a workspace and restores them', () => {
    const node: ConnectionNode = { id: 'server', type: 'connection', protocol: 'ssh', name: 'Server', host: 'h', port: 22, authentication: { method: 'agent' }, tags: [] };
    let state = syncViews(initialViews(), [tab('a'), tab('b')], 'b', 'root');
    const view = activeView(state);
    state = { ...state, views: [{ ...view, layout: splitPane(view.layout, 'root', 'vertical', 'split') }] };
    state = renameView(syncViews(addView(state, 'second'), [tab('a'), tab('b'), tab('c')], 'c', 'root'), 'second', 'Logs');
    const saved = toWorkspaceViews(state, [tab('a'), tab('b'), tab('c')]);
    expect(saved.views?.map(item => item.name)).toEqual(['Ansicht 1', 'Logs']);
    expect(saved.layout).toEqual(saved.views?.[0].layout);
    let next = 0;
    const restored = fromWorkspaceViews(saved, () => node, () => `id-${++next}`);
    expect(restored.tabs).toHaveLength(3);
    expect(restored.state.views.map(item => panes(item.layout).length)).toEqual([2, 1]);
    expect(toWorkspaceViews(restored.state, restored.tabs)).toEqual(saved);
  });

  it('keeps SSH file browsers apart from terminals of the same connection in workspaces', () => {
    const node: ConnectionNode = { id: 'server', type: 'connection', protocol: 'ssh', name: 'Server', host: 'h', port: 22, authentication: { method: 'agent' }, tags: [] };
    const terminal = { ...tab('a') };
    const files: TerminalTab = { id: 'b', connection: toTerminalConnection(node, true), ordinal: 1, status: 'connected' };
    const state = syncViews(initialViews(), [terminal, files], 'b', 'root');
    const saved = toWorkspaceViews(state, [terminal, files]);
    expect(saved.layout).toMatchObject({ connectionIds: ['server', 'server'], fileBrowsers: [1] });
    let next = 0;
    const restored = fromWorkspaceViews(saved, () => node, () => `id-${++next}`);
    expect(restored.tabs.map(item => [item.connection.protocol, item.ordinal])).toEqual([['ssh', 1], ['sftp', 1]]);
    expect(restored.tabs[1].connection).toMatchObject({ name: 'Server · Dateien', view: 'files' });
    expect(toWorkspaceViews(restored.state, restored.tabs)).toEqual(saved);
  });

  it('counts disabled connections skipped across all views of a workspace', () => {
    const node: ConnectionNode = { id: 'server', type: 'connection', protocol: 'cmd', name: 'Server', tags: [], disabled: true };
    let next = 0;
    const restored = fromWorkspaceViews({ layout: { type: 'pane', connectionIds: [] }, views: [
      { name: 'A', layout: { type: 'pane', connectionIds: ['server'] } }, { name: 'B', layout: { type: 'pane', connectionIds: ['server'] } },
    ] }, () => node, () => `id-${++next}`);
    expect(restored.tabs).toEqual([]);
    expect(restored.skipped).toBe(2);
  });

  it('keeps the name of a single renamed view and summarizes saved workspaces', () => {
    const state = renameView(syncViews(initialViews(), [tab('a')], 'a', 'root'), 'view-1', 'Produktion');
    const saved = toWorkspaceViews(state, [tab('a')]);
    expect(saved.views?.map(view => view.name)).toEqual(['Produktion']);
    expect(toWorkspaceViews(syncViews(initialViews(), [tab('a')], 'a', 'root'), [tab('a')])).not.toHaveProperty('views');
    const pane = (count: number) => ({ type: 'pane' as const, connectionIds: Array(count).fill('server') });
    expect(workspaceSummary({ id: 'w', name: 'W', layout: pane(2), views: [{ name: 'A', layout: pane(2) }, { name: 'B', layout: pane(3) }],
      windows: [{ bounds: { x: 0, y: 0, width: 800, height: 600 }, layout: pane(1) }] })).toBe('3 Ansichten · 6 Tabs · 1 weiteres Fenster');
    expect(workspaceSummary({ id: 'w', name: 'W', layout: pane(1) })).toBe('1 Ansicht · 1 Tab');
  });

  describe('viewTabIds', () => {
    const pane = (id: string, tabIds: string[]) => ({ type: 'pane' as const, id, tabIds, activeTabId: tabIds[0] ?? null });
    const state = {
      views: [
        { id: 'v1', name: 'A', layout: { type: 'split' as const, id: 's', direction: 'horizontal' as const, ratio: 0.5, first: pane('p1', ['a', 'b']), second: pane('p2', ['c']) } },
        { id: 'v2', name: 'B', layout: pane('p3', ['d']) },
      ],
      activeViewId: 'v1',
    };

    it('lists the tabs of all panes of a split view in pane order', () => {
      expect(viewTabIds(state, 'v1')).toEqual(['a', 'b', 'c']);
    });

    it('returns an empty list for an unknown view', () => {
      expect(viewTabIds(state, 'nope')).toEqual([]);
    });

    it('does not include tabs of other views', () => {
      expect(viewTabIds(state, 'v2')).toEqual(['d']);
      expect(viewTabIds(state, 'v1')).not.toContain('d');
    });
  });
});

describe('terminal views in en-US', () => {
  afterEach(async () => { await i18n.changeLanguage('de-DE'); });
  it('names new views and summarizes workspaces in English with plurals', async () => {
    await i18n.changeLanguage('en-US');
    expect(initialViews().views[0].name).toBe('View 1');
    expect(nextViewName(initialViews())).toBe('View 2');
    const pane = (count: number) => ({ type: 'pane' as const, connectionIds: Array(count).fill('server') });
    expect(workspaceSummary({ id: 'w', name: 'W', layout: pane(2), views: [{ name: 'A', layout: pane(2) }, { name: 'B', layout: pane(3) }],
      windows: [{ bounds: { x: 0, y: 0, width: 800, height: 600 }, layout: pane(1) }] })).toBe('3 views · 6 tabs · 1 more window');
    expect(workspaceSummary({ id: 'w', name: 'W', layout: pane(1) })).toBe('1 view · 1 tab');
  });
});
