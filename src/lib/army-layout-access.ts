import { PANEL_IDS, validateDesktop } from "./army-desktop";
import type { DesktopLayout, OwnerDesktop, PanelId } from "./army-desktop";

/** Prototype view simulation only. Production writes require server authorization. */
export type ArmyViewRole = "owner" | "member" | "visitor";
export const canDesignArmy = (role: unknown): role is "owner" => role === "owner";

/** Viewing preferences never move, resize, or overwrite the host's arrangement. */
export function armyViewingLayout(owner: DesktopLayout, collapsed: readonly PanelId[]): DesktopLayout {
  const next=structuredClone(owner);
  next.minimized=[...new Set([...next.minimized,...collapsed.filter(id=>PANEL_IDS.includes(id))])];
  return next;
}

export function saveArmyLayout(owner: OwnerDesktop, draft: DesktopLayout, role: ArmyViewRole): OwnerDesktop | null {
  return canDesignArmy(role) ? {...owner,layout:validateDesktop(draft)} : null;
}
