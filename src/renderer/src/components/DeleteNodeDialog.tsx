import type { VaultNode } from '../../../shared/vault/types';
import { jumpHostReferences } from '../connection-form';
import { useT } from '../i18n';
import { ConfirmDialog } from './ConfirmDialog';

interface DeleteNodeDialogProps {
  node: VaultNode;
  nodes: VaultNode[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Delete confirmation for a tree entry (context menu and Del key); folders remove their whole content. */
export function DeleteNodeDialog({ node, nodes, busy, onCancel, onConfirm }: DeleteNodeDialogProps) {
  const { t } = useT();
  if (node.type === 'folder') return <ConfirmDialog title={t('vault:folderEditor.confirmTitle', { name: node.name })}
    description={t('vault:folderEditor.confirmDescription')} busy={busy} onCancel={onCancel} onConfirm={onConfirm} />;
  const jumpCount = jumpHostReferences(nodes, node.id);
  return <ConfirmDialog title={t('connection:form.deleteTitle', { name: node.name })}
    description={jumpCount ? `${t('connection:form.deleteDescription')} ${t('connection:form.deleteJumpHint', { count: jumpCount })}` : t('connection:form.deleteDescription')}
    busy={busy} onCancel={onCancel} onConfirm={onConfirm} />;
}
