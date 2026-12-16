// @vitest-environment node
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fieldsFromConnection } from '../connection-form';
import { ClusterOptionsForm } from './ClusterOptionsForm';

const fields = fieldsFromConnection('kubernetes');
const render = (error: { field?: keyof typeof fields; message: string } | null = null) =>
  renderToStaticMarkup(createElement(ClusterOptionsForm, { idPrefix: 'p', fields, busy: false, error, onChange: () => {} }));

describe('ClusterOptionsForm', () => {
  it('renders namespace, production, read-only and the links in order', () => {
    const html = render();
    const positions = ['p-namespace', 'Produktion', 'Nur lesen', 'p-argoUrl', 'p-harborUrl'].map(needle => html.indexOf(needle));
    expect(positions.every(position => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
  it('marks the namespace field invalid and shows its error', () => {
    const html = render({ field: 'namespace', message: 'Bad' });
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('id="p-namespace-error"');
  });
  it('has no context or kubeconfig fields', () => {
    const html = render();
    expect(html).not.toContain('-context');
    expect(html).not.toContain('kubeconfig');
  });
});
