import { isHexColor } from '../../../shared/vault/appearance';
import './navigation-ui.css';

/** Decorative workspace colour (design-system exception). Without a valid colour: an invisible placeholder keeps names aligned, or nothing when `reserve` is false. */
export function WorkspaceDot({ color, reserve = true }: { color?: string; reserve?: boolean }) {
  if (!isHexColor(color)) return reserve ? <span className="workspace-dot is-empty" aria-hidden="true" /> : null;
  return <span className="workspace-dot" aria-hidden="true" style={{ color }} />;
}
