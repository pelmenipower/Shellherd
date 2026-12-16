import type { FolderNode } from '../../shared/vault/types';
import { DEFAULT_FOLDER_ICON } from '../../shared/vault/appearance';
import type { FolderEditorValues } from './components/FolderEditor';

/** Applies editor values to a folder; default icon, empty colour and empty comment are never stored. */
export function applyFolderEdit(node: FolderNode, { name, comment, icon, color }: FolderEditorValues): FolderNode {
  const rest: FolderNode = { ...node };
  delete rest.comment; delete rest.icon; delete rest.color;
  return {
    ...rest, name: name.trim(),
    ...(comment.trim() ? { comment: comment.trim() } : {}),
    ...(icon !== DEFAULT_FOLDER_ICON ? { icon } : {}),
    ...(color ? { color } : {}),
  };
}
