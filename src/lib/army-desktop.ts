import { DEFAULT_ARMY_MUSIC, parseArmyMusic } from "./army-music";
import { safeColor, validAsset } from "./theme";
import type { ThemeAsset } from "./theme";

/** Bounded, versioned layout data only; never CSS, content or permissions. */
export const PANEL_IDS = ["feed", "chat", "music", "board", "stancam"] as const;
export type PanelId = (typeof PANEL_IDS)[number];
export type PanelSize = { width: number; height: number };
export type GridPosition = { x: number; y: number };
export type DesktopLayout = {
  version: 1;
  order: PanelId[];
  sizes: Record<PanelId, PanelSize>;
  minimized: PanelId[];
  /** Additive to v1: legacy layouts acquire stable slots on first spatial edit. */
  positions?: Record<PanelId, GridPosition>;
};
export type Placement = PanelSize & GridPosition & { id: PanelId };
export const DESKTOP_COLUMNS = 12;
export const DESKTOP_ROW = 72;
export const DESKTOP_GAP = 16;
export const MIN_PANEL_WIDTH = 3;
export const MIN_PANEL_HEIGHT = 2;
export const MAX_PANEL_HEIGHT = 64;
export const DESKTOP_VERTICAL_STEP = 0.5;
export const DESKTOP_HORIZONTAL_STEP = 0.5;
const MAX_PANEL_Y = 10000;
const gridBound = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value * 1024) / 1024)) : fallback;
export const PERSONAL_DESKTOP_KEY = "stan-army:desktop:personal:v1:army-nova";
export const OWNER_DESKTOP_KEY = "stan-army:desktop:owner:v1:army-nova";
export const DEFAULT_DESKTOP: DesktopLayout = {
  version: 1, order: [...PANEL_IDS], minimized: [],
  sizes: { feed: { width: 8, height: 7 }, chat: { width: 4, height: 4 }, music: { width: 4, height: 3 }, board: { width: 8, height: 5 }, stancam: { width: 4, height: 5 } },
};
const isPanel = (value: unknown): value is PanelId => PANEL_IDS.includes(value as PanelId);
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" ? value as Record<string, unknown> : {};
const bounded = (value: unknown, min: number, max: number, fallback: number) => typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
export function overlaps(a: Placement, b: Placement) { return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y; }
function nearestSlot(item: Placement, placed: Placement[]): Placement {
  // A nearest free rectangle starts at the requested row or at an obstacle edge.
  // Candidate edges avoid a fixed search horizon (which previously lost tall panels).
  const rows = new Set([0, item.y, ...placed.flatMap((other) => [other.y + other.height, Math.max(0, other.y - item.height)])]);
  let best: Placement | null = null, cost = Infinity;
  const columns = new Set([item.x,0,DESKTOP_COLUMNS-item.width,...placed.flatMap((other)=>[other.x+other.width,other.x-item.width])]);
  for(let x=0;x<=DESKTOP_COLUMNS-item.width;x+=DESKTOP_HORIZONTAL_STEP) columns.add(x);
  for (const y of [...rows].sort((a,b) => a-b)) for (const x of [...columns].sort((a,b)=>a-b)) {
    if(x<0 || x+item.width>DESKTOP_COLUMNS) continue;
    const next = { ...item, x, y };
    if (placed.some((other) => overlaps(next, other))) continue;
    const score = Math.abs(y - item.y) * DESKTOP_COLUMNS + Math.abs(x - item.x) + (y < item.y ? .5 : 0);
    if (score < cost) { best = next; cost = score; }
  }
  return best!; // The bottom edge of the lowest obstacle is always free.
}
function legacySlots(layout: DesktopLayout): Placement[] {
  const placed: Placement[] = [];
  for (const id of layout.order) placed.push(nearestSlot({ id, ...layout.sizes[id], x:0, y:0 }, placed));
  return placed;
}
function allSlots(layout: DesktopLayout): Placement[] {
  return layout.positions
    ? layout.order.map((id) => ({ id, ...layout.sizes[id], ...layout.positions![id] }))
    : legacySlots(layout);
}
/** Only deliberate minimisation hides a panel. Invalid stored collisions are repaired. */
export function packDesktop(layout: DesktopLayout): Placement[] {
  const placed: Placement[] = [];
  for (const item of allSlots(layout)) {
    if (layout.minimized.includes(item.id)) continue;
    placed.push(placed.some((other) => overlaps(item, other)) ? nearestSlot(item, placed) : item);
  }
  return placed;
}
export function validateDesktop(value: unknown, fallback = DEFAULT_DESKTOP): DesktopLayout {
  const raw = record(value);
  if (raw.version !== 1) return structuredClone(fallback);
  const order = Array.isArray(raw.order) ? [...new Set(raw.order.filter(isPanel))] : [];
  for (const id of fallback.order) if (!order.includes(id)) order.push(id);
  const sizes = {} as Record<PanelId, PanelSize>;
  const positions = {} as Record<PanelId, GridPosition>;
  for (const id of PANEL_IDS) {
    const size = record(record(raw.sizes)[id]);
    sizes[id] = { width: gridBound(size.width, MIN_PANEL_WIDTH, DESKTOP_COLUMNS, fallback.sizes[id].width), height: gridBound(size.height, MIN_PANEL_HEIGHT, MAX_PANEL_HEIGHT, fallback.sizes[id].height) };
    const pos = record(record(raw.positions)[id]);
    positions[id] = { x: gridBound(pos.x, 0, DESKTOP_COLUMNS - sizes[id].width, 0), y: gridBound(pos.y, 0, MAX_PANEL_Y, 0) };
  }
  const result: DesktopLayout = { version: 1, order, sizes, minimized: Array.isArray(raw.minimized) ? [...new Set(raw.minimized.filter(isPanel))] : [] };
  const isNewCamera = !Array.isArray(raw.order) || !raw.order.includes("stancam");
  if (isNewCamera || raw.positions && PANEL_IDS.every((id) => record(raw.positions)[id])) {
    // Preserve the original windows' exact saved spaces before adding the new module.
    const existing = isNewCamera ? order.filter((id) => id !== "stancam") : order;
    const previous: DesktopLayout = { ...result, order: existing };
    if (raw.positions && existing.every((id)=>record(raw.positions)[id])) previous.positions = positions;
    const original = allSlots(previous);
    for (const item of original) positions[item.id] = {x:item.x,y:item.y};
    const placed = original.filter((item) => !result.minimized.includes(item.id)).reduce<Placement[]>((list,item)=>[...list,list.some((other)=>overlaps(item,other)) ? nearestSlot(item,list) : item],[]);
    for (const item of placed) positions[item.id] = {x:item.x,y:item.y};
    if (isNewCamera) {
      const music = placed.find((item)=>item.id === "music");
      const wanted: Placement = {id:"stancam",...sizes.stancam,x:Math.min(music?.x ?? 8,12-sizes.stancam.width),y:music ? music.y+music.height : 0};
      let camera: Placement | undefined;
      for (let height=wanted.height;height>=3;height--) {
        const candidate={...wanted,height};
        if (placed.every((item)=>!overlaps(candidate,item))) {camera=candidate;break;}
      }
      camera ??= nearestSlot(wanted,placed);
      positions.stancam={x:camera.x,y:camera.y};sizes.stancam={width:camera.width,height:camera.height};
    }
    result.positions = positions;
    for (const item of packDesktop(result)) positions[item.id] = { x: item.x, y: item.y };
  }
  return result;
}
export function parseDesktop(raw: string | null, fallback = DEFAULT_DESKTOP): DesktopLayout {
  if (!raw || raw.length > 8000) return structuredClone(fallback);
  try { return validateDesktop(JSON.parse(raw), fallback); } catch { return structuredClone(fallback); }
}
function snapshot(layout: DesktopLayout): DesktopLayout {
  const next = structuredClone(layout);
  next.positions = {} as Record<PanelId, GridPosition>;
  for (const item of allSlots(layout)) next.positions[item.id] = { x: item.x, y: item.y };
  for (const item of packDesktop(layout)) next.positions[item.id] = { x: item.x, y: item.y };
  return next;
}
/** Exchange the actual spaces, not just an abstract order; unrelated windows stay put. */
export function swapPanelSlots(layout: DesktopLayout, first: PanelId, second: PanelId): DesktopLayout {
  if (first === second) return layout;
  const next = snapshot(layout);
  [next.positions![first], next.positions![second]] = [next.positions![second], next.positions![first]];
  [next.sizes[first], next.sizes[second]] = [next.sizes[second], next.sizes[first]];
  next.order = next.order.map((id) => id === first ? second : id === second ? first : id);
  return next;
}
/** Place the active rectangle exactly; preserve sizes and move only collisions down. */
export function placePanel(layout: DesktopLayout, id: PanelId, position: GridPosition, size = layout.sizes[id]): DesktopLayout {
  const next = snapshot(layout);
  const safeSize = {
    width: gridBound(size.width, MIN_PANEL_WIDTH, DESKTOP_COLUMNS, layout.sizes[id].width),
    height: gridBound(size.height, MIN_PANEL_HEIGHT, MAX_PANEL_HEIGHT, layout.sizes[id].height),
  };
  const active: Placement = { id, ...safeSize, x: gridBound(position.x, 0, DESKTOP_COLUMNS - safeSize.width, 0), y: gridBound(position.y, 0, MAX_PANEL_Y, 0) };
  next.sizes[id] = safeSize; next.positions![id] = { x: active.x, y: active.y };
  const old = allSlots(layout).filter((item) => item.id !== id && !layout.minimized.includes(item.id));
  const placed: Placement[] = [active];
  // Resolve from top to bottom: displacement cascades naturally into later rows,
  // rather than teleporting the first neighbour below the entire page.
  for (const item of old.sort((a,b) => a.y-b.y || a.x-b.x)) {
    let moved = { ...item };
    let blockers = placed.filter((other) => overlaps(moved, other));
    while (blockers.length) {
      moved = { ...moved, y: Math.max(...blockers.map((other) => other.y + other.height)) };
      blockers = placed.filter((other) => overlaps(moved, other));
    }
    placed.push(moved);
  }
  for (const item of placed) {
    next.sizes[item.id] = { width: item.width, height: item.height };
    next.positions![item.id] = { x: item.x, y: item.y };
  }
  next.order = [...placed.sort((a,b) => a.y-b.y || a.x-b.x).map((item) => item.id), ...layout.order.filter((item) => layout.minimized.includes(item))];
  return next;
}
export function resizePanel(layout: DesktopLayout, id: PanelId, size: PanelSize, fromLeft = false): DesktopLayout {
  const current = packDesktop(layout).find((item) => item.id === id) ?? allSlots(layout).find((item) => item.id === id)!;
  const right = current.x + current.width;
  const width = gridBound(size.width, MIN_PANEL_WIDTH, fromLeft ? right : DESKTOP_COLUMNS - current.x, current.width);
  return placePanel(layout, id, { x: fromLeft ? right - width : current.x, y: current.y }, { width, height: size.height });
}
export function movePanel(layout: DesktopLayout, id: PanelId, index: number): DesktopLayout {
  const order = layout.order.filter((item) => item !== id);
  order.splice(Math.max(0, Math.min(order.length, index)), 0, id);
  return { ...layout, order };
}
export function setPanelMinimized(layout: DesktopLayout, id: PanelId, minimized: boolean): DesktopLayout {
  const next = snapshot(layout);
  next.minimized = minimized ? [...new Set([...layout.minimized, id])] : layout.minimized.filter((item) => item !== id);
  if (!minimized) {
    const item = { id, ...next.sizes[id], ...next.positions![id] };
    const visible = packDesktop(layout).filter((other) => other.id !== id);
    const fitted = visible.some((other) => overlaps(item, other)) ? nearestSlot(item, visible) : item;
    next.positions![id] = { x: fitted.x, y: fitted.y };
  }
  return next;
}
export function chatFirstDesktop(): DesktopLayout {
  return validateDesktop({ ...DEFAULT_DESKTOP, order: ["chat", "board", "feed", "music"], sizes: { chat: { width: 8, height: 5 }, board: { width: 4, height: 5 }, feed: { width: 8, height: 6 }, music: { width: 4, height: 3 } } });
}
export type DesktopLook = "black" | "electric" | "afterhours" | "chrome";
export type Participation = "mint" | "pink" | "yellow";
export type WindowColour = "mint" | "pink" | "blue" | "yellow" | "neutral" | "custom";
export type WindowSkin = "solid" | "leopard" | "grid";
export type WindowSurface = "dark" | "mint" | "pink" | "blue" | "yellow" | "cream" | "custom";
export type WindowTypeface = "sans" | "mono" | "chunky" | "serif";
export type WindowAppearance = { colour: WindowColour; skin: WindowSkin; surface: WindowSurface; typeface: WindowTypeface; customSurface: string; customAccent: string };
export type RoomAppearance = { colour: string; image: ThemeAsset | null; fit: "cover" | "tile"; position: "center" | "top" | "bottom"; dim: number };
export type HeaderAppearance = { colour: string; typeface: WindowTypeface };
export const MAX_DESKTOP_OWNER_LENGTH = 800_000;
export type OwnerDesktop = { version: 1; look: DesktopLook; participation: Participation; layout: DesktopLayout; windows: Record<PanelId, WindowAppearance>; room: RoomAppearance; header: HeaderAppearance; corners: "soft" | "square" | "round"; frame: "minimal" | "classic"; accent: string; music: string | null };
const defaultWindows: Record<PanelId, WindowAppearance> = { feed: {colour: "mint", skin: "solid", surface: "dark", typeface: "sans", customSurface: "#151718", customAccent: "#a7f3d0"}, chat: {colour: "pink", skin: "solid", surface: "dark", typeface: "sans", customSurface: "#151718", customAccent: "#a7f3d0"}, board: {colour: "blue", skin: "solid", surface: "dark", typeface: "sans", customSurface: "#151718", customAccent: "#a7f3d0"}, stancam: {colour: "pink", skin: "solid", surface: "dark", typeface: "sans", customSurface: "#151718", customAccent: "#a7f3d0"}, music: {colour: "yellow", skin: "solid", surface: "dark", typeface: "sans", customSurface: "#151718", customAccent: "#a7f3d0"} };
export function parseOwnerDesktop(raw: string | null): OwnerDesktop {
  const fallback: OwnerDesktop = { version: 1, look: "black", participation: "mint", layout: structuredClone(DEFAULT_DESKTOP), windows: structuredClone(defaultWindows), room: { colour: "#0b0c0d", image: null, fit: "cover", position: "center", dim: 25 }, header: { colour: "#111614", typeface: "sans" }, corners: "soft", frame: "minimal", accent: "#ff009d", music: DEFAULT_ARMY_MUSIC };
  if (!raw || raw.length > MAX_DESKTOP_OWNER_LENGTH) return fallback;
  try {
    const value = record(JSON.parse(raw)); if (value.version !== 1) return fallback;
    const windows = structuredClone(defaultWindows);
    for (const id of PANEL_IDS) {
      const item = record(record(value.windows)[id]);
      if (["mint", "pink", "blue", "yellow", "neutral", "custom"].includes(String(item.colour))) windows[id].colour = item.colour as WindowColour;
      if (["dark", "mint", "pink", "blue", "yellow", "cream", "custom"].includes(String(item.surface))) windows[id].surface = item.surface as WindowSurface;
      if (["sans", "mono", "chunky", "serif"].includes(String(item.typeface))) windows[id].typeface = item.typeface as WindowTypeface;
      windows[id].customSurface = safeColor(item.customSurface, "#151718");
      windows[id].customAccent = safeColor(item.customAccent, "#a7f3d0");
      if (["solid", "leopard", "grid"].includes(String(item.skin))) windows[id].skin = item.skin as WindowSkin;
    }
    const room = record(value.room), header = record(value.header);
    return { version: 1,
      look: ["black", "electric", "afterhours", "chrome"].includes(String(value.look)) ? value.look as DesktopLook : fallback.look,
      participation: ["mint", "pink", "yellow"].includes(String(value.participation)) ? value.participation as Participation : fallback.participation,
      layout: validateDesktop(value.layout), windows,
      room: { colour: safeColor(room.colour, fallback.room.colour), image: validAsset(room.image), fit: room.fit === "tile" ? "tile" : "cover", position: room.position === "top" || room.position === "bottom" ? room.position : "center", dim: bounded(room.dim, 0, 85, 25) },
      header: { colour: safeColor(header.colour, fallback.header.colour), typeface: ["sans", "mono", "chunky", "serif"].includes(String(header.typeface)) ? header.typeface as WindowTypeface : "sans" },
      corners: value.corners === "square" || value.corners === "round" ? value.corners : "soft",
      frame: value.frame === "classic" ? "classic" : "minimal",
      accent: safeColor(value.accent, fallback.accent),
      music: value.music === undefined ? DEFAULT_ARMY_MUSIC : parseArmyMusic(value.music)?.url ?? null,
    };
  } catch { return fallback; }
}

/** Rows are vertically connected groups: a wide window moves past a whole paired row. */
function desktopRows(layout: DesktopLayout, id: PanelId): Placement[][] {
  const visible = packDesktop(layout);
  const active = visible.find((item) => item.id === id);
  if (!active) return [];
  // Only this panel's horizontal lane matters. A tall panel in the next column
  // must not connect every staggered row and disable vertical movement.
  const rows: Placement[][] = [];
  for (const panel of visible.filter((item) => item.x < active.x + active.width && item.x + item.width > active.x).sort((a,b) => a.y-b.y || a.x-b.x)) {
    const current = rows.at(-1);
    const bottom = current ? Math.max(...current.map((item)=>item.y+item.height)) : -1;
    if (current && panel.y < bottom) current.push(panel);
    else rows.push([panel]);
  }
  return rows;
}
export function canMovePanelRow(layout: DesktopLayout, id: PanelId, direction: -1 | 1): boolean {
  const rows = desktopRows(layout, id), index = rows.findIndex((row)=>row.some((item)=>item.id===id));
  const active = packDesktop(layout).find((item) => item.id === id);
  return !!active && (direction === -1 ? active.y > 0 : active.y < MAX_PANEL_Y) && index >= 0;
}
export function movePanelRow(layout: DesktopLayout, id: PanelId, direction: -1 | 1): DesktopLayout {
  if (!canMovePanelRow(layout,id,direction)) return layout;
  const rows = desktopRows(layout, id), index = rows.findIndex((row)=>row.some((item)=>item.id===id));
  const active = rows[index], target = rows[index + direction];
  if (!active) return layout;
  const selected = active.find((item) => item.id === id)!;
  if (!target) return placePanel(layout, id, { x:selected.x, y:direction === -1 ? 0 : selected.y + selected.height });
  const targetBottom = Math.max(...target.map((item) => item.y + item.height));
  const targetTop = Math.min(...target.map((item) => item.y));
  if (direction === -1 && selected.y > targetBottom)
    return placePanel(layout,id,{x:selected.x,y:targetBottom});
  if (direction === 1 && selected.y + selected.height < targetTop)
    return placePanel(layout,id,{x:selected.x,y:targetTop-selected.height});
  const first = direction === -1 ? target : active, second = direction === -1 ? active : target;
  const firstTop = Math.min(...first.map((item)=>item.y)), firstBottom = Math.max(...first.map((item)=>item.y+item.height));
  const secondTop = Math.min(...second.map((item)=>item.y)), secondBottom = Math.max(...second.map((item)=>item.y+item.height));
  const gap = secondTop-firstBottom;
  const next = snapshot(layout);
  for (const item of first) next.positions![item.id].y += secondBottom-secondTop+gap;
  for (const item of second) next.positions![item.id].y -= firstBottom-firstTop+gap;
  return placePanel(next,id,next.positions![id]);
}

/** Direct manipulation never silently rearranges another panel. */
export function tryPlacePanel(layout:DesktopLayout,id:PanelId,position:GridPosition,size=layout.sizes[id]):DesktopLayout|null {
  const width=gridBound(size.width,MIN_PANEL_WIDTH,DESKTOP_COLUMNS,layout.sizes[id].width);
  const height=gridBound(size.height,MIN_PANEL_HEIGHT,MAX_PANEL_HEIGHT,layout.sizes[id].height);
  const candidate:Placement={id,width,height,x:gridBound(position.x,0,DESKTOP_COLUMNS-width,0),y:gridBound(position.y,0,MAX_PANEL_Y,0)};
  if(packDesktop(layout).some(item=>item.id!==id && overlaps(candidate,item))) return null;
  return placePanel(layout,id,candidate,{width,height});
}

/** Clamp a dragged resize at occupied edges; keep every neighbour's rectangle intact. */
export function resizePanelInPlace(layout:DesktopLayout,id:PanelId,size:PanelSize,fromLeft=false):DesktopLayout {
  const visible=packDesktop(layout), current=visible.find(item=>item.id===id);
  if(!current) return layout;
  const others=visible.filter(item=>item.id!==id), right=current.x+current.width;
  const width=gridBound(size.width,MIN_PANEL_WIDTH,fromLeft ? right : DESKTOP_COLUMNS-current.x,current.width);
  const height=gridBound(size.height,MIN_PANEL_HEIGHT,MAX_PANEL_HEIGHT,current.height);
  const widths=[width,current.width,...others.map(item=>fromLeft ? right-item.x-item.width : item.x-current.x)].filter(value=>value>=Math.min(width,current.width) && value<=width);
  const heights=[height,current.height,...others.map(item=>item.y-current.y)].filter(value=>value>=Math.min(height,current.height) && value<=height);
  let best:Placement|undefined, score=Infinity;
  for(const w of new Set(widths)) for(const h of new Set(heights)) {
    const candidate={id,width:w,height:h,x:fromLeft ? right-w : current.x,y:current.y};
    if(others.some(item=>overlaps(candidate,item))) continue;
    const cost=(width-w)**2+(height-h)**2;
    if(cost<score) {best=candidate;score=cost;}
  }
  return best ? tryPlacePanel(layout,id,best,best) ?? layout : layout;
}

/** Optional owner action: close existing vertical holes, keeping columns and sizes. */
export function tidyDesktop(layout:DesktopLayout):DesktopLayout {
  const next=snapshot(layout), placed:Placement[]=[];
  for(const item of packDesktop(layout).sort((a,b)=>a.y-b.y || a.x-b.x)) {
    let candidate={...item,y:0};
    let blockers=placed.filter(other=>overlaps(candidate,other));
    while(blockers.length) {
      candidate={...candidate,y:Math.max(...blockers.map(other=>other.y+other.height))};
      blockers=placed.filter(other=>overlaps(candidate,other));
    }
    placed.push(candidate);next.positions![item.id]={x:candidate.x,y:candidate.y};
  }
  next.order=[...placed.sort((a,b)=>a.y-b.y || a.x-b.x).map(item=>item.id),...layout.order.filter(id=>layout.minimized.includes(id))];
  return next;
}
