# Owner-designed Armies

Approved 5 December 2026. This replaces the earlier plan for each member to maintain a movable personal desktop.

The owner shapes the space; the community brings it to life. Owners choose the modules, positions, sizes and visual identity. Members share that recognisable arrangement, with personal controls for reading and listening comfortably. The invitation to create another Army remains at the bottom of the page.

## Playground implementation

Review `/nova-playground`. The small **Demo view** selector switches between Army owner, Member and Visitor. It simulates the proposed interface; it is not authentication.

Owner controls:

- **Army style** retains the existing themes, room settings, fonts and per-panel appearance editor.
- **Edit layout** reveals title-bar drag handles, resize corners, spatial commands and exact sizing/position fields.
- Changes remain a draft until **Save layout**. **Cancel layout** restores the previously saved arrangement.
- **Layout tools → Tidy gaps** closes existing vertical gaps without changing module sizes or columns. It previews as a draft until Save.
- Hiding a module during layout editing excludes it from the saved Army layout. The editing dock allows it to be restored before saving.
- Source links and music settings are available only in the owner view.

Member and visitor controls:

- The saved owner arrangement is the starting and authoritative layout.
- Dragging, resizing, style editing and music configuration are unavailable.
- Expand is a temporary focused view. Collapse and Restore view are personal to the current visit. They do not write layout or style data.
- View clean substitutes neutral Stan Army styling without changing the owner’s design, source links or layout.
- Modules the owner has hidden do not appear in the member’s restore dock.
- Posting, chat, reactions and other community contributions retain their existing prototype behaviour.

The same panel nodes remain mounted during ordinary viewing, rearrangement and personal collapse/expansion, preserving drafts and active embeds. Disabling the music module in the saved owner layout removes its iframe; it is not loaded invisibly for visitors.

## Storage and compatibility

The existing `stan-army:desktop:owner:v1:army-nova` record stores appearance, music and the canonical layout. Saves are local to this device; no shared backend or publication is implemented.

The old `stan-army:desktop:personal:v1:army-nova` record is preserved but no longer overrides the owner layout. Owners can explicitly import it into a draft through **Edit layout → Layout tools → Use previous arrangement**. Save adopts that arrangement; Cancel leaves the saved owner layout and old personal record untouched.

Changing demo roles discards unsaved design drafts and resets temporary focus/collapse choices. It never silently commits an owner draft. Storage failure keeps the changed design available for the visit and announces that it could not be saved.

## Boundaries

Client role checks demonstrate the intended UI and guard handlers, but they are not a security boundary. Production layout/style/source writes must be authorised on the server against Army ownership or delegated design permissions. Verification alone does not grant those permissions.

This change does not add custom CSS, real accounts, a module catalogue, billing or publishing. The proposed advanced CSS editor needs a separate scoped implementation.

## Validation

Unit coverage checks owner-only draft saves, preservation of appearance/music, member-view immutability and owner-hidden module behaviour. Browser checks cover Save/Cancel, no draft writes, member/visitor controls, personal collapse/expand/restore, iframe continuity, clean view, role changes, legacy import, owner-hidden modules, refresh persistence and owner/member widths from 320–1440px. Provider playback uses an explicitly labelled fixture for interaction tests; actual playback is not certified by these checks.

Direct dragging and resizing keep other panels stationary. Free placements use edge snapping; occupied drops require an explicit swap or another free location. Only deliberate row moves, Tidy gaps and temporary focused views reorganise surrounding panels.
