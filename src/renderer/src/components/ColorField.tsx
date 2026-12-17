import { useEffect, useRef, type ReactNode } from 'react';
import { isHexColor } from '../../../shared/vault/appearance';
import { useT } from '../i18n';

/** Start value of input[type=color] without a colour: the picker needs hex; equals --color-text-muted (dark). */
export const APPEARANCE_PICKER_FALLBACK = '#aeb3bc';

export interface ColorFieldProps {
  /** Ids: `${idPrefix}-color` (picker), `${idPrefix}-color-value` (value); `${idPrefix}-color-error` is only referenced when invalid. */
  idPrefix: string;
  /** '' = default colour. */
  color: string;
  busy: boolean;
  /** aria-label of the picker. */
  label: string;
  /** title of the picker. */
  title: string;
  /** The caller shows a colour error under `${idPrefix}-color-error`. */
  invalid?: boolean;
  /** Every pick (input event) and the reset button. */
  onColor: (color: string) => void;
  /** Picker closed with a new value (native change event) and the reset button; omit in forms with their own save. */
  onCommit?: (color: string) => void;
}

/** Picker, readable value and "Standardfarbe" as a fragment; the caller supplies the surrounding row. */
export function ColorField({ idPrefix, color, busy, label, title, invalid, onColor, onCommit }: ColorFieldProps): ReactNode {
  const { t } = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const onCommitRef = useRef(onCommit);
  useEffect(() => { onCommitRef.current = onCommit; });
  // React's onChange fires on every input event; commit only on the native change event.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return undefined;
    const listener = () => onCommitRef.current?.(input.value);
    input.addEventListener('change', listener);
    return () => input.removeEventListener('change', listener);
  }, []);
  return (
    <>
      <input type="color" id={`${idPrefix}-color`} ref={inputRef} aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${idPrefix}-color-value ${idPrefix}-color-error` : `${idPrefix}-color-value`} aria-label={label} title={title}
        value={isHexColor(color) ? color : APPEARANCE_PICKER_FALLBACK}
        disabled={busy} onChange={event => onColor(event.target.value)} />
      <span className="connection-color-value" id={`${idPrefix}-color-value`}>{color || t('connection:form.appearance.colorDefaultValue')}</span>
      <button className="secondary-button" type="button" disabled={busy || !color} onClick={() => { onColor(''); onCommit?.(''); }}>{t('connection:form.appearance.defaultColor')}</button>
    </>
  );
}
