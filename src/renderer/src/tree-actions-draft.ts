import type { VaultSettings } from '../../shared/vault/types';
import { DEFAULT_TREE_ACTIONS, TREE_ACTIONS, TREE_ACTION_GROUPS, effectiveTreeActions, treeActionsFor, withTreeActions } from './tree-actions';
import type { TreeActionBindingValue, TreeActionGroup, TreeActionId } from './tree-actions';

export type TreeActionsDraft = Record<TreeActionGroup, TreeActionBindingValue>;

const copy = (value: TreeActionBindingValue): TreeActionBindingValue => ({ doubleClick: value.doubleClick, quick: [...value.quick] });

export function draftFromSettings(settings: VaultSettings | undefined): TreeActionsDraft {
  return Object.fromEntries(TREE_ACTION_GROUPS.map(group => [group, effectiveTreeActions(settings, group)])) as TreeActionsDraft;
}

const same = (a: TreeActionBindingValue, b: TreeActionBindingValue): boolean =>
  a.doubleClick === b.doubleClick && a.quick.length === b.quick.length && a.quick.every((id, index) => id === b.quick[index]);

/** With `initial`, only groups that differ from it are written; untouched ones keep their stored form (unknown ids, newer syncs). */
export function settingsFromDraft(settings: VaultSettings, draft: TreeActionsDraft, initial?: TreeActionsDraft): VaultSettings {
  return TREE_ACTION_GROUPS.reduce((acc, group) => initial && same(initial[group], draft[group]) ? acc : withTreeActions(acc, group, draft[group]), settings);
}

/** Double-click-capable ids of the group, 'none' last. */
export function doubleClickOptions(group: TreeActionGroup): TreeActionId[] {
  const ids = treeActionsFor(group).filter(id => TREE_ACTIONS[id].doubleClick);
  return [...ids.filter(id => id !== 'none'), ...ids.filter(id => id === 'none')];
}

/** Quick-capable ids of the group that are not in the list yet. */
export function quickCandidates(group: TreeActionGroup, quick: readonly TreeActionId[]): TreeActionId[] {
  return treeActionsFor(group).filter(id => TREE_ACTIONS[id].quick && !quick.includes(id));
}

export function addQuick(quick: readonly TreeActionId[], id: TreeActionId): TreeActionId[] {
  return quick.includes(id) ? [...quick] : [...quick, id];
}

export function removeQuick(quick: readonly TreeActionId[], index: number): TreeActionId[] {
  return quick.filter((_, i) => i !== index);
}

export function moveQuick(quick: readonly TreeActionId[], from: number, to: number): TreeActionId[] {
  const next = [...quick];
  if (from < 0 || from >= next.length) return next;
  const target = Math.min(Math.max(to, 0), next.length - 1);
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item!);
  return next;
}

/** Target index for moveQuick when `from` is dropped before/after the item at `over`. */
export function dropIndex(from: number, over: number, position: 'before' | 'after'): number {
  const slot = position === 'before' ? over : over + 1;
  return from < slot ? slot - 1 : slot;
}

/** Only this group goes back to DEFAULT_TREE_ACTIONS. */
export function resetGroup(draft: TreeActionsDraft, group: TreeActionGroup): TreeActionsDraft {
  return { ...draft, [group]: copy(DEFAULT_TREE_ACTIONS[group]) };
}
