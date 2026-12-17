import type { ReactNode } from 'react';
import { useT } from '../i18n';
import { ColorField } from './ColorField';

export { APPEARANCE_PICKER_FALLBACK } from './ColorField';

export interface AppearanceFieldsProps<Name extends string> {
  idPrefix: string;
  icons: readonly Name[];
  /** Currently chosen icon; compared with ===, may be any string (ConnectionFields.icon is string). */
  selected: string;
  /** '' = default colour. */
  color: string;
  busy: boolean;
  labels: { icons: string; color: string; colorTitle: string };
  iconLabel: (icon: Name) => string;
  renderIcon: (icon: Name, color: string | undefined) => ReactNode;
  error?: { field: 'icon' | 'color'; message: string } | null;
  onIcon: (icon: Name) => void;
  onColor: (color: string) => void;
}

export function AppearanceFields<Name extends string>({ idPrefix, icons, selected, color, busy, labels, iconLabel, renderIcon, error, onIcon, onColor }: AppearanceFieldsProps<Name>): ReactNode {
  const { t } = useT();
  return (
    <fieldset className="connection-appearance">
      <legend>{t('connection:form.appearance.legend')}</legend>
      <div className="connection-appearance-controls">
        <div className="connection-icon-options" aria-label={labels.icons}>
          {icons.map((icon, index) => <button key={icon} type="button" id={index === 0 ? `${idPrefix}-icon` : undefined} disabled={busy}
            aria-label={t('connection:form.appearance.iconButton', { name: iconLabel(icon) })}
            title={iconLabel(icon)} aria-pressed={selected === icon} onClick={() => onIcon(icon)}>
            {renderIcon(icon, color || undefined)}
          </button>)}
        </div>
        <ColorField idPrefix={idPrefix} color={color} busy={busy} label={labels.color} title={labels.colorTitle} invalid={error?.field === 'color'} onColor={onColor} />
      </div>
      {error?.field === 'color' && <p className="field-error" id={`${idPrefix}-color-error`} role="alert">{error.message}</p>}
      {error?.field === 'icon' && <p className="field-error" id={`${idPrefix}-icon-error`} role="alert">{error.message}</p>}
    </fieldset>
  );
}
