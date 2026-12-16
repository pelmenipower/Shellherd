import { useEffect, useId, useRef, useState } from 'react';
import { formatDateTime, formatNumber } from '../../../shared/format';
import type { SyncAdminUser, SyncLabErrorCode, SyncLabReply, SyncLabRequest, SyncLabState, SyncTeamLink } from '../../../shared/sync-lab';
import { needsPrivateNetwork } from '../../../shared/sync-server-url.mjs';
import { useT } from '../i18n';
import { syncErrorKeys, teamLinkInput, teamLinkStatus } from '../sync-lab-view';
import { ConfirmDialog } from './ConfirmDialog';
import '../sync-lab.css';
import '../settings-ui.css';

type DropClient<R> = R extends unknown ? Omit<R, 'clientId'> : never;
type Draft = DropClient<SyncLabRequest>;
type Callback = () => void;
type OkHandler = (reply: Extract<SyncLabReply, { ok: true }>) => void;
export type TeamAct = (draft: Draft) => Promise<SyncLabReply>;
export type TeamLoad = { ok: true; state: SyncLabState } | { ok: false; code: SyncLabErrorCode };

/** Connects to the stored server and loads users and links: close, connect, openSession, adminUsers, adminTeamLinks. Never pins a certificate or enrolls. */
export async function loadTeam(act: TeamAct, serverUrl: string): Promise<TeamLoad> {
  const first = await act({ kind: 'close' });
  if (!first.ok && first.code !== 'stale') return { ok: false, code: first.code };
  const drafts: Draft[] = [
    needsPrivateNetwork(serverUrl) ? { kind: 'connect', serverUrl, privateNetwork: true } : { kind: 'connect', serverUrl },
    { kind: 'openSession' }, { kind: 'adminUsers' }, { kind: 'adminTeamLinks' },
  ];
  let state: SyncLabState | undefined;
  for (const draft of drafts) {
    const reply = await act(draft);
    if (!reply.ok) return { ok: false, code: reply.code };
    state = reply.state;
  }
  return { ok: true, state: state! };
}

/** The sync dialog starts its own connection, so ours is closed first. */
export async function openInDialog(act: TeamAct, open: Callback): Promise<void> {
  try { await act({ kind: 'close' }); } catch { /* The dialog connects anew either way. */ }
  open();
}

export interface TeamPanelProps {
  phase: 'connecting' | 'failed' | 'ready';
  error: SyncLabErrorCode | null;
  host: string;
  selfName: string;
  users: SyncAdminUser[];
  links: SyncTeamLink[];
  busy: boolean;
  /** Shown once, in the reply that created it. */
  teamLink: string | null;
  copied: boolean;
  days: string;
  max: string;
  now: number;
  onDays: (value: string) => void;
  onMax: (value: string) => void;
  onCreate: () => void;
  onCopy: () => void;
  onToggle: (user: SyncAdminUser) => void;
  onRemove: (user: SyncAdminUser) => void;
  onRevoke: (id: string) => void;
  onOpenDialog: () => void;
}

/** Team administration view of one multi-user server; state-free so every state can be rendered in tests. */
export function TeamPanel(props: TeamPanelProps) {
  const { t } = useT(); const id = useId();
  const { phase, busy } = props;
  const error = props.error === null ? null : t(syncErrorKeys[props.error]);
  if (phase === 'connecting') return <p className="settings-hint team-loading" role="status">{t('app:settings.team.loading')}</p>;
  if (phase === 'failed') return <div className="team-settings">
    {error && <p className="field-error" role="alert">{error}</p>}
    <button type="button" className="secondary-button" disabled={busy} onClick={props.onOpenDialog}>{t('app:settings.team.openDialog')}</button>
  </div>;
  const input = teamLinkInput(props.days, props.max);
  return <div className="team-settings">
    <p className="settings-hint">{t('app:settings.team.intro')}</p>
    {error && <p className="field-error" role="alert">{error}</p>}
    <section className="team-block" aria-labelledby={`${id}-users`}>
      <h4 id={`${id}-users`}>{t('app:settings.team.usersTitle', { host: props.host })}</h4>
      <ul className="team-list">{props.users.map(user => {
        const self = user.username === props.selfName;
        return <li key={user.username} className="team-row">
          <div className="team-row-main">
            <strong>{user.username}</strong>
            {user.role === 'admin' && <span className="sync-lab-badge">{t('app:settings.team.badgeAdmin')}</span>}
            {self && <span className="sync-lab-badge">{t('app:settings.team.badgeSelf')}</span>}
            {user.disabledAt !== null && <span className="sync-lab-badge">{t('app:settings.team.badgeDisabled')}</span>}
            <span className="sync-lab-caption">{t('app:settings.team.usage', { count: user.devices, size: formatNumber(user.bytes / 1048576, { maximumFractionDigits: 1 }) })}</span>
            <span className="sync-lab-caption">{t('app:settings.team.since', { date: formatDateTime(user.createdAt, 'short') })}</span>
          </div>
          {!self && <div className="team-row-actions">
            <button type="button" className="secondary-button" disabled={busy} onClick={() => props.onToggle(user)}>{user.disabledAt === null ? t('app:settings.team.disable') : t('app:settings.team.enable')}</button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => props.onRemove(user)}>{t('app:settings.team.remove')}</button>
          </div>}
        </li>;
      })}</ul>
    </section>
    <section className="team-block" aria-labelledby={`${id}-link`}>
      <h4 id={`${id}-link`}>{t('app:settings.team.linkTitle')}</h4>
      <div className="settings-field">
        <label htmlFor={`${id}-days`}>{t('app:settings.team.linkDays')}</label>
        <input id={`${id}-days`} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} value={props.days} readOnly={busy} aria-describedby={`${id}-limits`}
          aria-invalid={input === null || undefined} onChange={event => props.onDays(event.target.value)} />
      </div>
      <div className="settings-field">
        <label htmlFor={`${id}-max`}>{t('app:settings.team.linkMax')}</label>
        <input id={`${id}-max`} type="text" inputMode="numeric" autoComplete="off" spellCheck={false} value={props.max} readOnly={busy} aria-describedby={`${id}-limits`}
          aria-invalid={input === null || undefined} onChange={event => props.onMax(event.target.value)} />
      </div>
      <p className="settings-hint" id={`${id}-limits`}>{t('app:settings.team.linkLimits')}</p>
      <div className="team-row-actions">
        <button type="button" className="secondary-button" disabled={busy || input === null} onClick={props.onCreate}>{t('app:settings.team.linkCreate')}</button>
      </div>
      {props.teamLink !== null && <div className="team-link-shown" role="status">
        <code className="sync-lab-code">{props.teamLink}</code>
        <div className="team-row-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={props.onCopy}>{t('app:settings.team.copy')}</button>
          {props.copied && <span className="sync-lab-caption">{t('app:settings.team.copied')}</span>}
        </div>
        <p className="settings-hint">{t('app:settings.team.linkOnce')}</p>
      </div>}
    </section>
    <section className="team-block" aria-labelledby={`${id}-links`}>
      <h4 id={`${id}-links`}>{t('app:settings.team.linksTitle')}</h4>
      {props.links.length === 0 ? <p className="settings-hint">{t('app:settings.team.noLinks')}</p> : <ul className="team-list">{props.links.map(link => {
        const status = teamLinkStatus(link, props.now);
        const date = formatDateTime(link.expiresAt, 'short');
        const uses = link.maxUses === null ? t('app:settings.team.linkUses', { date, count: link.joined.length }) : t('app:settings.team.linkUsesMax', { date, used: link.joined.length, max: link.maxUses });
        const joined = link.joined.length > 0 ? t('app:settings.team.joined', { names: link.joined.map(item => item.username).join(', ') }) : t('app:settings.team.joinedNone');
        const closed = status === 'revoked' ? t('app:settings.team.revokedAt', { date: formatDateTime(link.revokedAt ?? 0, 'short') }) : status === 'expired' ? t('app:settings.team.expired') : t('app:settings.team.usedUp');
        return <li key={link.id} className="team-row" data-closed={status === 'open' ? undefined : ''}>
          <div className="team-row-main">
            <span className={status === 'open' ? undefined : 'settings-hint'}>{status === 'open' ? uses : closed}</span>
            <span className="sync-lab-caption">{joined}</span>
          </div>
          {status === 'open' && <div className="team-row-actions">
            <button type="button" className="secondary-button" disabled={busy} onClick={() => props.onRevoke(link.id)}>{t('app:settings.team.revoke')}</button>
          </div>}
        </li>;
      })}</ul>}
    </section>
  </div>;
}

/** Settings tab "Team": own sync connection (own clientId), closed on leave; the invitation link lives only in this component's state. */
export function TeamSettings({ serverUrl, busy: parentBusy, onOpenDialog }: { serverUrl: string; busy: boolean; onOpenDialog: () => void }) {
  const { t } = useT();
  const [clientId] = useState(() => crypto.randomUUID());
  const mounted = useRef(false); const pending = useRef(false);
  const [phase, setPhase] = useState<TeamPanelProps['phase']>('connecting');
  const [error, setError] = useState<SyncLabErrorCode | null>(null);
  const [state, setState] = useState<SyncLabState>({ phase: 'idle' });
  const [working, setWorking] = useState(false);
  const [teamLink, setTeamLink] = useState<string | null>(null); const [copied, setCopied] = useState(false);
  const [days, setDays] = useState('7'); const [max, setMax] = useState('');
  const [removing, setRemoving] = useState<SyncAdminUser | null>(null);
  const act: TeamAct = draft => window.desktopApi.syncLabAction({ ...draft, clientId } as SyncLabRequest);
  useEffect(() => {
    mounted.current = true;
    void loadTeam(act, serverUrl).then(result => {
      if (!mounted.current) return;
      if (result.ok) { setState(result.state); setPhase('ready'); } else { setError(result.code); setPhase('failed'); }
    }).catch(() => { if (mounted.current) { setError('connection'); setPhase('failed'); } });
    return () => { mounted.current = false; void window.desktopApi.syncLabAction({ kind: 'close', clientId }).catch(() => {}); };
  }, [clientId, serverUrl]);
  /** One admin action at a time; everything is disabled meanwhile. */
  async function run(draft: Draft, onOk?: OkHandler): Promise<void> {
    if (pending.current) return;
    pending.current = true; setWorking(true); setError(null);
    try {
      const reply = await act(draft);
      if (!mounted.current) return;
      if (!reply.ok) { setError(reply.code); if (reply.state) setState(reply.state); return; }
      setState(reply.state); onOk?.(reply);
    } catch { if (mounted.current) setError('connection'); }
    finally { pending.current = false; if (mounted.current) setWorking(false); }
  }
  const busy = parentBusy || working;
  function create(): void {
    const input = teamLinkInput(days, max);
    if (!input) return;
    setCopied(false);
    void run({ kind: 'adminCreateTeamLink', ...input }, reply => setTeamLink(reply.teamLink ?? null));
  }
  function copy(): void {
    if (teamLink === null) return;
    void window.desktopApi.writeClipboardText(teamLink).then(() => { if (mounted.current) setCopied(true); }).catch(() => {});
  }
  return <>
    <TeamPanel phase={phase} error={error} host={new URL(serverUrl).hostname} selfName={state.account?.username ?? ''} users={state.admin?.users ?? []} links={state.admin?.teamLinks ?? []}
      busy={busy} teamLink={teamLink} copied={copied} days={days} max={max} now={Date.now()} onDays={setDays} onMax={setMax} onCreate={create} onCopy={copy}
      onToggle={user => void run({ kind: 'adminUser', username: user.username, action: user.disabledAt === null ? 'disable' : 'enable' })}
      onRemove={setRemoving} onRevoke={linkId => void run({ kind: 'adminRevokeTeamLink', id: linkId })}
      onOpenDialog={() => void openInDialog(act, onOpenDialog)} />
    {removing && <ConfirmDialog title={t('app:settings.team.removeTitle', { name: removing.username })} description={t('app:settings.team.removeBody')} confirmLabel={t('app:settings.team.remove')}
      busy={false} onCancel={() => setRemoving(null)} onConfirm={() => { const name = removing.username; setRemoving(null); void run({ kind: 'adminUser', username: name, action: 'remove' }); }} />}
  </>;
}
