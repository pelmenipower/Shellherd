import type { ConnectionFields } from '../connection-form';
import { useT } from '../i18n';

interface ClusterOptionsFormProps {
  /** Prefix for element ids, shared with the surrounding ConnectionForm. */
  idPrefix: string;
  fields: ConnectionFields;
  busy: boolean;
  error: { field?: keyof ConnectionFields; message: string } | null;
  onChange: (patch: Partial<ConnectionFields>) => void;
}

const LINK_FIELDS = {
  argoUrl: { label: 'connection:cluster.links.argo', placeholder: 'https://argocd.example.com' },
  harborUrl: { label: 'connection:cluster.links.harbor', placeholder: 'https://harbor.example.com' },
} as const;

/** Namespace, protection switches and web links of a cluster connection. */
export function ClusterOptionsForm({ idPrefix, fields, busy, error, onChange }: ClusterOptionsFormProps) {
  const { t } = useT();

  const fieldError = (field: keyof ConnectionFields) => error?.field === field
    ? <p className="field-error" id={`${idPrefix}-${field}-error`} role="alert">{error.message}</p> : null;

  return (
    <>
      <div className="editor-field">
        <label htmlFor={`${idPrefix}-namespace`}>{t('connection:cluster.namespace.label')}</label>
        <input id={`${idPrefix}-namespace`} type="text" placeholder={t('connection:cluster.namespace.placeholder')} value={fields.namespace} disabled={busy} autoComplete="off" spellCheck={false}
          aria-invalid={error?.field === 'namespace' || undefined}
          aria-describedby={error?.field === 'namespace' ? `${idPrefix}-namespace-error` : undefined}
          onChange={event => onChange({ namespace: event.target.value })} />
        {fieldError('namespace')}
      </div>

      <label className="editor-checkbox"><input type="checkbox" checked={fields.production === 'on'} disabled={busy}
        onChange={event => onChange({ production: event.target.checked ? 'on' : 'off' })} />{t('connection:cluster.production')}</label>
      <p className="editor-hint">{t('connection:cluster.productionHint')}</p>
      <label className="editor-checkbox"><input type="checkbox" checked={fields.readOnly === 'on'} disabled={busy}
        onChange={event => onChange({ readOnly: event.target.checked ? 'on' : 'off' })} />{t('connection:cluster.readOnly')}</label>
      <p className="editor-hint">{t('connection:cluster.readOnlyHint')}</p>

      <fieldset>
        <legend>{t('connection:cluster.links.legend')}</legend>
        <p className="editor-hint">{t('connection:cluster.links.hint')}</p>
        {(Object.keys(LINK_FIELDS) as (keyof typeof LINK_FIELDS)[]).map(field => <div className="editor-field" key={field}>
          <label htmlFor={`${idPrefix}-${field}`}>{t(LINK_FIELDS[field].label)}</label>
          <input id={`${idPrefix}-${field}`} type="url" inputMode="url" value={fields[field]} disabled={busy} autoComplete="off" spellCheck={false}
            placeholder={LINK_FIELDS[field].placeholder} aria-invalid={error?.field === field || undefined}
            aria-describedby={error?.field === field ? `${idPrefix}-${field}-error` : undefined}
            onChange={event => onChange(field === 'argoUrl' ? { argoUrl: event.target.value } : { harborUrl: event.target.value })} />
          {fieldError(field)}
        </div>)}
      </fieldset>
    </>
  );
}
