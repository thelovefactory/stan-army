"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Camera, Check, ChevronDown, GripVertical, Maximize2, MessageCircle, MessageSquare, Minus, Music2, MoreHorizontal, Newspaper, Palette, Plus, RotateCcw } from "lucide-react";
import { useDemo } from "./demo-provider";
import { fanNotes } from "@/lib/fan-space";
import { DesktopChat, DesktopComposer, DesktopDiscussions, DesktopPost } from "./nova-layout-study";
import { StanStarIcon } from "./stan-icons";
import {
  DESKTOP_COLUMNS, DESKTOP_GAP, DESKTOP_ROW, DESKTOP_VERTICAL_STEP, DESKTOP_HORIZONTAL_STEP, MIN_PANEL_WIDTH, MIN_PANEL_HEIGHT, MAX_PANEL_HEIGHT, OWNER_DESKTOP_KEY, PANEL_IDS, PERSONAL_DESKTOP_KEY,
  canMovePanelRow, movePanelRow, movePanel, packDesktop, parseDesktop, parseOwnerDesktop, resizePanel, setPanelMinimized, swapPanelSlots, tryPlacePanel, resizePanelInPlace, tidyDesktop,
} from "@/lib/army-desktop";
import type { DesktopLayout, OwnerDesktop, PanelId, Placement } from "@/lib/army-desktop";
import { edgeScrollSpeed, resizeRect, moveRect } from "@/lib/army-grid-geometry";
import { armyViewingLayout, canDesignArmy, saveArmyLayout } from "@/lib/army-layout-access";
import type { ArmyViewRole } from "@/lib/army-layout-access";
import { StanCam } from "./stan-cam";
import { ArmyStreamPlayer } from "./army-stream-player";
import { ArmyStyleEditor } from "./army-style-editor";
import type { StyleScope, StyleSection } from "./army-style-editor";
import { readableDesktopColour as readableColor } from "@/lib/army-style-editor";
import s from "./army-desktop-playground.module.css";

const names: Record<PanelId, string> = { feed: "The Army", chat: "Army Chat", board: "Discussions", music: "Army Stereo", stancam: "StanCam" };
const icons = { feed: Newspaper, chat: MessageCircle, board: MessageSquare, music: Music2, stancam: Camera };
const eventName = "stan-army:desktop-updated";
const serverSnapshot = () => null;
const clientReady = () => true;
const serverReady = () => false;
function read(key: string) { try { return window.localStorage.getItem(key); } catch { return null; } }
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback); window.addEventListener(eventName, callback);
  return () => { window.removeEventListener("storage", callback); window.removeEventListener(eventName, callback); };
}
function subscribeDesktop(callback: () => void) {
  const query = window.matchMedia("(min-width: 1000px)"); query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
const desktopSnapshot = () => window.matchMedia("(min-width: 1000px)").matches;

type Gesture = {
  id: PanelId; kind: "move" | "resize" | "resize-left"; pointerId: number;
  startX: number; startY: number; stepX: number; base: DesktopLayout;
  handle: HTMLButtonElement;
  slots: Record<PanelId, { x: number; y: number; width: number; height: number; titleHeight:number }>;
  pointer: {x:number; y:number; altKey:boolean};
  moved: boolean;
  verticalIntent: -1 | 0 | 1;
  previewKey?:string;
};

export function ArmyDesktopPlayground() {
  const demo = useDemo();
  const [role,setRole]=useState<ArmyViewRole>("owner");
  const canDesign=canDesignArmy(role);
  const [clean,setClean]=useState(false);
  const [collapsed,setCollapsed]=useState<PanelId[]>([]);
  const [layoutDraft,setLayoutDraft]=useState<DesktopLayout|null>(null);
  const layoutEditing=canDesign && layoutDraft!==null;
  const cleanAppearance=useMemo(()=>parseOwnerDesktop(null),[]);
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  const joined = demo.enlisted.includes("army-nova");
  const ownerRaw = useSyncExternalStore(subscribe, () => read(OWNER_DESKTOP_KEY), serverSnapshot);
  const personalRaw = useSyncExternalStore(subscribe, () => read(PERSONAL_DESKTOP_KEY), serverSnapshot);
  const savedOwner = useMemo(() => parseOwnerDesktop(ownerRaw), [ownerRaw]);
  const [unsavedOwner, setUnsavedOwner] = useState<OwnerDesktop | null>(null);
  const committedOwner = unsavedOwner ?? savedOwner;
  const [draftOwner, setDraftOwner] = useState<OwnerDesktop | null>(null);
  const design = canDesign ? draftOwner ?? committedOwner : committedOwner;
  const owner = clean ? {...cleanAppearance,layout:design.layout,music:design.music} : design;
  const [editorVisible, setEditorVisible] = useState(false);
  const [styleScope, setStyleScope] = useState<StyleScope>("feed");
  const [styleSection, setStyleSection] = useState<StyleSection>("themes");
  const styleTrigger = useRef<HTMLButtonElement>(null);
  const styleReturn = useRef<HTMLElement | null>(null);
  const viewingLayout=useMemo(()=>armyViewingLayout(design.layout,collapsed),[design.layout,collapsed]);
  const layout=layoutEditing ? layoutDraft : viewingLayout;
  const docked=layoutEditing ? layout.minimized : collapsed.filter(id=>!design.layout.minimized.includes(id));
  const desktop = useSyncExternalStore(subscribeDesktop, desktopSnapshot, () => false);
  const [modern, setModern] = useState(true);
  const [musicEditing, setMusicEditing] = useState(false);
  const [warning, setWarning] = useState(false);
  const [interacting, setInteracting] = useState(false);
  const [gridMinHeight, setGridMinHeight] = useState(0);
  const [active, setActive] = useState<PanelId>("chat");
  const [focused, setFocused] = useState<PanelId | null>(null);
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<{ id: PanelId; kind: "move" | "resize" | "resize-left"; layout: DesktopLayout; placement:Placement; target?:PanelId; blocked?:boolean; constrained?:boolean } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const edgeScrollFrame = useRef<number | null>(null);
  const draft = useRef<DesktopLayout | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const dockRefs = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({});
  const frames = useRef<Partial<Record<PanelId, HTMLElement | null>>>({});
  const visibleFocus=focused && !layout.minimized.includes(focused) ? focused : null;
  const displayLayout = (preview?.kind !== "move" ? preview?.layout : null) ?? (visibleFocus ? resizePanel(layout, visibleFocus, { width: 12, height: Math.max(6, layout.sizes[visibleFocus].height) }) : layout);
  const placements = packDesktop(displayLayout);
  const ghost = preview ? preview.target ? placements.find(item=>item.id===preview.target) : preview.placement : undefined;
  // Keep DOM nodes stable throughout gestures: moving DOM nodes can lose pointer capture.
  const ordered = desktop ? PANEL_IDS : layout.order;
  const join = () => { if (!joined) demo.toggle("army-nova"); };

  function save(next: DesktopLayout, message: string) {
    if (!layoutEditing) return;
    setLayoutDraft(next); setNotice(message);
  }
  function beginLayout() {
    if (!canDesign || draftOwner) return;
    finish(false); setFocused(null); setCollapsed([]); setClean(false); setMusicEditing(false);
    setLayoutDraft(structuredClone(committedOwner.layout)); setNotice("Editing the Army layout. Save to keep your changes.");
  }
  function cancelLayout() {
    finish(false); setLayoutDraft(null); setFocused(null); setNotice("Layout changes cancelled.");
  }
  function commitLayout() {
    if (!layoutDraft) return;
    const next=saveArmyLayout(committedOwner,layoutDraft,role);
    if (!next) return;
    finish(false); saveOwner(next,"Army layout saved on this device. Members see this arrangement.");
    setLayoutDraft(null); setCollapsed([]); setFocused(null);
  }
  function changeRole(next:ArmyViewRole) {
    finish(false); setLayoutDraft(null); setDraftOwner(null); setEditorVisible(false);
    setMusicEditing(false); setFocused(null); setCollapsed([]); setModern(true); setRole(next);
    setNotice("Demo view changed. Unsaved design changes were discarded.");
  }
  function saveOwner(next: OwnerDesktop, message: string) {
    if (!canDesign) return;
    try {
      localStorage.setItem(OWNER_DESKTOP_KEY, JSON.stringify(next)); setUnsavedOwner(null); setWarning(false);
      window.dispatchEvent(new Event(eventName)); setNotice(message);
    } catch { setUnsavedOwner(next); setWarning(true); setNotice("Host changes are visible for this visit but could not be saved."); }
  }
  function openStyle(id?: PanelId) {
    if (!canDesign || layoutEditing) return;
    setClean(false); setMusicEditing(false);
    if (!editorVisible || id) styleReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : styleTrigger.current;
    finish(false); setFocused(null);
    if (!draftOwner) setDraftOwner(structuredClone(committedOwner));
    if (id) { setStyleScope(id); setStyleSection("panels"); }
    setEditorVisible(true);
  }
  function hideStyle() {
    setEditorVisible(false);
    requestAnimationFrame(() => {
      const origin = styleReturn.current;
      if (origin?.isConnected && !origin.closest("[hidden]")) origin.focus({preventScroll:true});
      else styleTrigger.current?.focus({preventScroll:true});
    });
  }
  function cancelStyle() { setDraftOwner(null); hideStyle(); }
  function commitStyle(next: OwnerDesktop) {
    if (!canDesign) return;
    saveOwner(next, "Army style saved on this device."); setDraftOwner(null); hideStyle();
  }
  function reset() {
    if (!layoutEditing) return;
    finish(false); setFocused(null); setLayoutDraft(structuredClone(committedOwner.layout));
    setNotice("Unsaved layout changes reset.");
  }
  function minimize(id: PanelId) {
    const hidden=layout.minimized.includes(id);
    if (focused===id) setFocused(null);
    if (layoutEditing) {
      save(setPanelMinimized(layout,id,!hidden),`${names[id]} ${hidden ? "added to" : "hidden from"} the Army layout. Save to keep this change.`);
    } else {
      if (design.layout.minimized.includes(id)) return;
      setCollapsed(previous=>previous.includes(id) ? previous.filter(item=>item!==id) : [...previous,id]);
      setNotice(`${names[id]} ${hidden ? "restored" : "collapsed"} for your visit.`);
    }
    if (!hidden) requestAnimationFrame(()=>dockRefs.current[id]?.focus());
  }
  function resize(id: PanelId, width: number, height = displayLayout.sizes[id].height) {
    if (!layoutEditing) return;
    const next = resizePanelInPlace(displayLayout, id, { width, height });
    setFocused(null);
    save(next, `${names[id]}: ${next.sizes[id].width} columns wide, ${next.sizes[id].height} rows high. Save layout to keep your changes.`);
  }
  function positionPanel(id:PanelId,x:number,y:number) {
    if(!layoutEditing) return;
    const next=tryPlacePanel(displayLayout,id,{x,y});
    if(next) {setFocused(null);save(next,`${names[id]} moved.`);} else setNotice("That space is occupied. Choose a gap or swap panels.");
  }
  function move(id: PanelId, index: number) {
    if (!layoutEditing) return;
    const target = layout.order[index];
    save(desktop && target && target !== id && !layout.minimized.includes(target) ? swapPanelSlots(layout, id, target) : movePanel(layout, id, index), `${names[id]} moved.`);
  }
  function moveRow(id: PanelId, direction: -1 | 1) {
    if (!layoutEditing) return;
    if (!desktop) { move(id,layout.order.indexOf(id)+direction); return; }
    const before = frames.current[id]?.getBoundingClientRect().top;
    setFocused(null);
    save(movePanelRow(displayLayout,id,direction), `${names[id]} row moved ${direction === -1 ? "up" : "down"}.`);
    requestAnimationFrame(() => {
      const after = frames.current[id]?.getBoundingClientRect().top;
      if (before !== undefined && after !== undefined) window.scrollBy({top:after-before,behavior:"instant"});
      frames.current[id]?.querySelector<HTMLButtonElement>("button[aria-label^='Move ']")?.focus({preventScroll:true});
    });
  }
  function finish(commit: boolean) {
    const current = gesture.current;
    const next = draft.current;
    if (edgeScrollFrame.current !== null) cancelAnimationFrame(edgeScrollFrame.current);
    edgeScrollFrame.current = null;
    gesture.current = null; draft.current = null; setPreview(null); setInteracting(false);
    if (current?.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
    const scrollY = window.scrollY;
    if(commit && current?.moved && current.kind === "move" && !next) setNotice("That space is occupied. Choose a gap, or drop on a panel to swap.");
    if (commit && current && next) { setFocused(null); save(next, `${names[current.id]} ${current.kind === "move" ? "moved" : "resized"}. Save layout to keep your changes.`); requestAnimationFrame(() => window.scrollTo({top:scrollY,behavior:"instant"})); }
  }
  useEffect(() => {
    const dismiss = (event: globalThis.PointerEvent) => {
      for (const menu of document.querySelectorAll<HTMLDetailsElement>("[data-desktop-playground] details[open]")) {
        if (!menu.contains(event.target as Node)) menu.open = false;
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  useEffect(() => {
    const cancel = () => {
      const current = gesture.current;
      if (!current) return;
      if (edgeScrollFrame.current !== null) cancelAnimationFrame(edgeScrollFrame.current);
      edgeScrollFrame.current = null;
      gesture.current = null; draft.current = null; setPreview(null); setInteracting(false);
      if (current.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
    };
    const visibility = () => { if (document.hidden) cancel(); };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && gesture.current) { event.preventDefault(); event.stopPropagation(); cancel(); }
    };
    window.addEventListener("resize", cancel); window.addEventListener("blur", cancel); document.addEventListener("visibilitychange", visibility); window.addEventListener("keydown", escape, true);
    return () => { if (edgeScrollFrame.current !== null) cancelAnimationFrame(edgeScrollFrame.current); gesture.current = null; window.removeEventListener("resize", cancel); window.removeEventListener("blur", cancel); document.removeEventListener("visibilitychange", visibility); window.removeEventListener("keydown", escape, true); };
  }, []);

  function start(event: PointerEvent<HTMLButtonElement>, id: PanelId, kind: Gesture["kind"]) {
    if (!layoutEditing || !desktop || gesture.current || event.button !== 0 || !grid.current) return;
    event.preventDefault();
    event.currentTarget.focus({preventScroll:true});
    for (const menu of grid.current.querySelectorAll("details[open]")) menu.removeAttribute("open");
    const bounds = grid.current.getBoundingClientRect();
    setGridMinHeight(bounds.height);
    const slots = {} as Gesture["slots"];
    for (const item of packDesktop(displayLayout)) {
      const rect = frames.current[item.id]!.getBoundingClientRect();
      slots[item.id] = { x: rect.x, y: rect.y + window.scrollY, width: rect.width, height: rect.height, titleHeight:frames.current[item.id]!.querySelector("header")!.getBoundingClientRect().height };
    }
    setActive(id); setInteracting(true);
    gesture.current = { id, kind, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY + window.scrollY,
      stepX: (grid.current.getBoundingClientRect().width + DESKTOP_GAP) / DESKTOP_COLUMNS,
      base: displayLayout, handle: event.currentTarget, slots,
      pointer: {x:event.clientX,y:event.clientY,altKey:event.altKey}, moved:false, verticalIntent:0 };
    const started = gesture.current;
    const scrollAtEdge = () => {
      if (gesture.current !== started) return;
      if (started.kind === "move" && started.moved) {
        const speed = edgeScrollSpeed(started.pointer.y,window.innerHeight,started.verticalIntent);
        if (speed) {
          const before = window.scrollY;
          window.scrollBy({top:speed,behavior:"instant"});
          if (window.scrollY !== before) updateGesture(started.pointer.x,started.pointer.y,started.pointer.altKey);
        }
      }
      edgeScrollFrame.current = requestAnimationFrame(scrollAtEdge);
    };
    edgeScrollFrame.current = requestAnimationFrame(scrollAtEdge);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function track(event: PointerEvent<HTMLButtonElement>) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    updateGesture(event.clientX,event.clientY,event.altKey);
  }
  function updateGesture(clientX: number, clientY: number, altKey: boolean) {
    const current = gesture.current;
    if (!current) return;
    const pointerDy = clientY-current.pointer.y;
    if (Math.abs(pointerDy)>=.5) current.verticalIntent = pointerDy<0 ? -1 : 1;
    current.pointer = {x:clientX,y:clientY,altKey};
    const dx = clientX - current.startX, dy = clientY + window.scrollY - current.startY;
    if (Math.abs(dx) + Math.abs(dy) < 6) { current.moved = false; current.previewKey=undefined; draft.current = null; setPreview(null); return; }
    current.moved = true;
    const origin=packDesktop(current.base).find(item=>item.id===current.id)!;
    const others=Object.entries(current.slots).filter(([id])=>id!==current.id).map(([,rect])=>rect);
    let next:DesktopLayout|null, placement:Placement, target:PanelId|undefined, constrained=false;
    if (current.kind !== "move") {
      const box=resizeRect(current.slots[current.id],others,dx,dy,current.kind === "resize-left",DESKTOP_GAP);
      const wanted={width:(box.width+DESKTOP_GAP)/current.stepX,height:(box.height+DESKTOP_GAP)/(DESKTOP_ROW+DESKTOP_GAP)};
      next=resizePanelInPlace(current.base,current.id,wanted,current.kind === "resize-left");
      placement=packDesktop(next).find(item=>item.id===current.id)!;
      constrained=Math.abs(placement.width-wanted.width)*current.stepX>1 || Math.abs(placement.height-wanted.height)*(DESKTOP_ROW+DESKTOP_GAP)>1;
    } else {
      const x=clientX,y=clientY+window.scrollY;
      target=current.base.order.find(id=>{
        const rect=current.slots[id];
        if(id===current.id || !rect || x<rect.x || x>rect.x+rect.width || y<rect.y || y>rect.y+rect.height) return false;
        return altKey || y<=rect.y+rect.titleHeight || x>=rect.x+rect.width*.2 && x<=rect.x+rect.width*.8 && y<=rect.y+rect.height*.8;
      });
      const box=moveRect(current.slots[current.id],others,dx,dy,DESKTOP_GAP);
      const position={x:Math.min(DESKTOP_COLUMNS-origin.width,Math.max(0,origin.x+(box.x-current.slots[current.id].x)/current.stepX)),y:Math.max(0,origin.y+(box.y-current.slots[current.id].y)/(DESKTOP_ROW+DESKTOP_GAP))};
      placement={...origin,...position};
      next=target ? swapPanelSlots(current.base,current.id,target) : tryPlacePanel(current.base,current.id,position);
    }
    const key=JSON.stringify({placement,target,constrained,blocked:next===null});
    if(current.previewKey===key) return;
    current.previewKey=key; draft.current=next;
    setPreview({id:current.id,kind:current.kind,layout:next ?? current.base,placement,target,blocked:next===null,constrained});
  }

  function keys(event: KeyboardEvent<HTMLButtonElement>, id: PanelId, resizing = false, fromLeft = false) {
    if (!layoutEditing) return;
    if (event.key === "Escape") { finish(false); return; }
    const directions: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
    const direction = directions[event.key]; if (!direction) return;
    event.preventDefault(); setActive(id);
    if (resizing || event.shiftKey) {
      if (!desktop) { setNotice("Window sizes fit this view. Restore the desktop on a larger screen to resize."); return; }
      const size = displayLayout.sizes[id];
      const next = resizePanelInPlace(displayLayout, id, { width: size.width + (/Left|Right/.test(event.key) ? direction * DESKTOP_HORIZONTAL_STEP * (fromLeft ? -1 : 1) : 0), height: size.height + (/Up|Down/.test(event.key) ? direction * DESKTOP_VERTICAL_STEP : 0) }, fromLeft);
      setFocused(null);
      save(next, `${names[id]} resized. Save layout to keep your changes.`);
    } else if (desktop) {
      setFocused(null);
      const slot = packDesktop(displayLayout).find((item) => item.id === id)!;
      const next=tryPlacePanel(displayLayout,id,{x:slot.x+(/Left|Right/.test(event.key) ? direction*DESKTOP_HORIZONTAL_STEP : 0),y:slot.y+(/Up|Down/.test(event.key) ? direction*DESKTOP_VERTICAL_STEP : 0)});
      if(next) save(next,`${names[id]} moved.`); else setNotice("That space is occupied. Move into a gap or swap panels.");
    } else if (/Up|Down/.test(event.key)) moveRow(id,direction as -1 | 1);
  }

  return <main id="main" className={`${s.desktop} ${s[owner.look]}`} data-desktop-playground data-layout-editing={layoutEditing ? "true" : undefined} data-view-role={role} data-clean-view={clean ? "true" : undefined} data-interacting={interacting ? "true" : undefined} data-interface={modern ? "modern" : "original"} data-animated-background={owner.room.image?.animated ? "true" : undefined} data-room-style={owner.look} data-editor-open={editorVisible ? "true" : undefined} data-window-corners={owner.corners} data-window-frame={owner.frame} data-header-typeface={owner.header.typeface}
    style={{ "--participation": { mint: "#e1f5eb", pink: "#fce8f3", yellow: "#fff6d5" }[owner.participation],
      "--page-colour": owner.room.colour, "--header-colour": owner.header.colour, "--header-ink": readableColor("#f3f5f3", owner.header.colour),
      "--header-font": { sans: "Arial,Helvetica,sans-serif", mono: "'Courier New',monospace", chunky: "DesktopChunky,Impact,sans-serif", serif: "Georgia,serif" }[owner.header.typeface],
      "--violet": owner.accent, "--button-colour": owner.accent, "--button-ink": owner.accent === "#ff009d" ? "#ffffff" : readableColor("#ffffff", owner.accent),
      backgroundImage: owner.room.image ? `linear-gradient(#000000${Math.round(owner.room.dim * 2.55).toString(16).padStart(2, "0")},#000000${Math.round(owner.room.dim * 2.55).toString(16).padStart(2, "0")}),url("${owner.room.image.dataUrl}")` : undefined,
      backgroundSize: owner.room.image ? owner.room.fit === "tile" ? "auto, 320px auto" : "cover" : undefined,
      backgroundRepeat: owner.room.image ? owner.room.fit === "tile" ? "repeat" : "no-repeat" : undefined,
      backgroundPosition: owner.room.image ? `center ${owner.room.position}` : undefined,
    } as CSSProperties}
    onKeyDown={(event) => { if (event.key === "Escape") { if (gesture.current) finish(false); else if (editorVisible) hideStyle(); else {
      const openMenu = Array.from(event.currentTarget.querySelectorAll<HTMLDetailsElement>("details[open]")).find((menu) => menu.querySelector("summary")?.getClientRects().length);
      if (openMenu) { openMenu.open = false; openMenu.querySelector("summary")?.focus(); }
      else if (focused) setFocused(null);
    } } }}>
    <div className={s.wrap}>
      <header className={s.armyHeader} aria-labelledby="playground-army-name">
      <div className={s.breadcrumb}><Link href="/armies/nova"><ArrowLeft size={14} />Original Army</Link><div className={s.headerControls}>
        {canDesign && <label className={s.viewSelect}><span className="sr-only">Interface style</span><select aria-label="Interface style" value={modern ? "modern" : "original"} onChange={(event) => setModern(event.target.value === "modern")}><option value="modern">Modern view</option><option value="original">Original view</option></select><ChevronDown size={12} aria-hidden="true" /></label>}
        <button className={s.styleTrigger} aria-pressed={clean} disabled={layoutEditing || !!draftOwner} onClick={()=>setClean(!clean)}>{clean ? "View custom" : "View clean"}</button>
        {canDesign && <button ref={styleTrigger} className={s.styleTrigger} disabled={layoutEditing} aria-expanded={editorVisible} onClick={() => editorVisible ? hideStyle() : openStyle()}><Palette size={14} />{draftOwner ? "Editing style" : "Army style"}<ChevronDown size={12} aria-hidden="true" /></button>}
        {canDesign && !layoutEditing && <button className={s.styleTrigger} disabled={!ready || !!draftOwner} onClick={beginLayout}>Edit layout</button>}
        {layoutEditing && <>
          <button className={s.styleTrigger} onClick={cancelLayout}>Cancel layout</button>
          <button className={`${s.styleTrigger} ${s.saveLayout}`} onClick={commitLayout}><Check size={14} />Save layout</button>
          <details className={`${s.ownerSettings} ${s.layoutSettings}`}><summary>Layout tools<ChevronDown size={12} aria-hidden="true" /></summary><div>
            <button onClick={()=>{setFocused(null);save(tidyDesktop(layout),"Vertical gaps closed. Save layout to keep your changes.");}}><ArrowUp size={16} />Tidy gaps</button>
            <button className={s.resetStyle} onClick={reset}><RotateCcw size={16} />Reset changes</button>
            {personalRaw && <button onClick={()=>{setLayoutDraft(parseDesktop(personalRaw,committedOwner.layout));setNotice("Previous arrangement imported as a draft. Save to use it for the Army.");}}>Use previous arrangement</button>}
          </div></details>
        </>}
        {!layoutEditing && (collapsed.length>0 || focused) && <button className={s.styleTrigger} onClick={()=>{setCollapsed([]);setFocused(null);}}>Restore view</button>}
        <label className={s.viewSelect}><span className="sr-only">Demo view</span><select aria-label="Demo view" disabled={!ready} value={role} onChange={(event)=>changeRole(event.target.value as ArmyViewRole)}><option value="owner">Army owner · demo</option><option value="member">Member · demo</option><option value="visitor">Visitor · demo</option></select><ChevronDown size={12} aria-hidden="true" /></label>
        </div><span>LOCAL DEMO</span></div>
      <div className={s.identity}>
        <Image src="/images/artist.jpg" alt="Nova Reign" width={66} height={66} priority />
        <div><span className={s.eyebrow}>s/nova · FAN-RUN · ALTERNATIVE R&B</span><h1 id="playground-army-name">Nova Reign’s Army <StanStarIcon size={30} /></h1><p>The music brought you here. Make yourself at home.</p><small>Hosted by <Link href="/fans/jess-wav">@jess.wav</Link> · 2,408 demo stans</small></div>
        <button className={s.join} aria-pressed={joined} onClick={() => demo.toggle("army-nova")}>{joined ? <Check size={17} /> : <Plus size={17} />}{joined ? "Joined" : "Join this Army"}</button>
      </div>
      </header>

      <p className={warning ? s.status : "sr-only"} role="status" aria-live="polite">{notice}</p>
      <p id="desktop-key-help" hidden={!layoutEditing} className="sr-only">Drag into free space. Nearby edges snap to a 16 pixel gutter. Neighbours stay in place; occupied drops are marked. Drop onto another window’s title bar or centre to exchange spaces. Drop in an empty gap to place it there. Arrow keys on a title move it across the grid. Shift plus arrows resizes it. Arrow keys on the corner resize. Escape cancels dragging. Sizing also has a menu. Mobile uses stacked windows.</p>
      {focused && <button className={s.focusReturn} onClick={() => setFocused(null)}><ArrowLeft size={16} />Back to Army view</button>}

      <div ref={grid} className={`${s.grid} ${preview ? s.gridActive : ""}`} style={{"--grid-height":`${Math.max(placements.length ? 0 : 200,...placements.map((item)=>(item.y+item.height)*(DESKTOP_ROW+DESKTOP_GAP)-DESKTOP_GAP),preview ? (preview.placement.y+preview.placement.height)*(DESKTOP_ROW+DESKTOP_GAP)-DESKTOP_GAP : 0)}px`,...(interacting ? {minHeight:gridMinHeight} : {})} as CSSProperties} data-window-grid>
        {ordered.map((id) => {
          const placement = placements.find((item) => item.id === id);
          const hidden = layout.minimized.includes(id);
          const Icon = icons[id];
          const size = displayLayout.sizes[id];
          const visiblePlacement = preview?.kind === "move" && preview.id === id ? preview.placement : placement;
          return <section key={id} ref={(element) => { frames.current[id] = element; }} hidden={hidden}
            className={`${s.window} ${active === id ? s.active : ""} ${preview?.id === id ? s.moving : ""}`}
            data-panel-id={id} data-swap-target={preview?.target===id ? "true" : undefined} data-player-size={id === "music" && owner.music?.startsWith("https://open.spotify.com/") && !musicEditing ? size.height >= 5 ? "full" : "compact" : undefined} data-style-selected={editorVisible && styleScope === id ? "true" : undefined} data-window-colour={owner.windows[id].colour} data-window-skin={owner.windows[id].skin} data-panel-surface={owner.windows[id].surface} data-panel-typeface={owner.windows[id].typeface} data-expanded={focused === id ? "true" : undefined} aria-labelledby={`window-title-${id}`}
            style={{ ...(owner.windows[id].surface === "custom" ? {
                "--surface-bg": owner.windows[id].customSurface,
                "--surface-ink": readableColor("#f3f4f3", owner.windows[id].customSurface),
                "--surface-muted": readableColor("#9caaa3", owner.windows[id].customSurface),
                "--surface-rule": `color-mix(in srgb,${owner.windows[id].customSurface} 70%,${readableColor("#f3f4f3", owner.windows[id].customSurface)})`,
              } : {}), ...(owner.windows[id].colour === "custom" ? { "--accent": owner.windows[id].customAccent } : {}),
              "--panel-left": `calc(${(visiblePlacement?.x ?? 0) / DESKTOP_COLUMNS} * (100% + ${DESKTOP_GAP}px))`,
              "--panel-top": `${(visiblePlacement?.y ?? 0) * (DESKTOP_ROW+DESKTOP_GAP)}px`,
              "--panel-width": `calc(${size.width / DESKTOP_COLUMNS} * (100% + ${DESKTOP_GAP}px) - ${DESKTOP_GAP}px)`,
              "--window-height": `${size.height * DESKTOP_ROW + (size.height - 1) * DESKTOP_GAP}px` } as CSSProperties}
            onFocusCapture={() => setActive(id)} onPointerDownCapture={() => setActive(id)}>
            <header className={s.titlebar}>
              <h2 id={`window-title-${id}`} className="sr-only">{names[id]}</h2>
              {layoutEditing ? <button className={s.dragHandle} aria-label={`Move ${names[id]}`} aria-describedby="desktop-key-help"
                onPointerDown={(event) => start(event, id, "move")} onPointerMove={track}
                onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)} onLostPointerCapture={() => { if (gesture.current) finish(false); }}
                onKeyDown={(event) => keys(event, id)} title="Drop on a panel to swap · drop in a gap to place · arrow keys to move">
                <GripVertical className={s.grip} size={15} /><Icon size={17} /><span className={s.windowTitle}>{names[id]}</span>
              </button> : <div className={s.panelLabel}><Icon size={15} /><span className={s.windowTitle}>{names[id]}</span></div>}
              {canDesign && <button className={s.windowControl} disabled={layoutEditing} aria-label={`Edit ${names[id]} style`} title={`Style ${names[id]}`} onClick={() => openStyle(id)}><Palette size={13} /></button>}
              <details className={s.windowMenu} onKeyDown={(event) => {
                if (event.key === "Escape" && event.currentTarget.open) { event.stopPropagation(); for (const submenu of event.currentTarget.querySelectorAll("details[open]")) submenu.removeAttribute("open"); event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); }
              }}>
                <summary aria-label={`Panel options ${names[id]}`} title="Panel options"><MoreHorizontal size={15} /></summary>
                <div>
                  {id === "music" && canDesign && !draftOwner && <>
                    <button onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); setMusicEditing(true); }}><Music2 size={14} />Change music</button>
                  </>}
                  {layoutEditing && <div className={s.rowMoves} role="group" aria-label="Move entire row">
                  <button aria-label="Move row up" title="Move entire row up" disabled={desktop ? !canMovePanelRow(displayLayout,id,-1) : layout.order.indexOf(id) === 0} onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); moveRow(id,-1); }}><ArrowUp size={15} />Move up</button>
                  <button aria-label="Move row down" title="Move entire row down" disabled={desktop ? !canMovePanelRow(displayLayout,id,1) : layout.order.indexOf(id) === layout.order.length - 1} onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); moveRow(id,1); }}><ArrowDown size={15} />Move down</button>
                  </div>}
                  <button aria-label={`${focused === id ? "Restore" : "Expand"} ${names[id]}`} onClick={(event) => { const menu = event.currentTarget.closest("details"); const trigger = menu?.querySelector("summary"); for (const submenu of menu?.querySelectorAll("details[open]") ?? []) submenu.removeAttribute("open"); menu?.removeAttribute("open"); trigger?.focus({preventScroll:true}); setFocused(focused === id ? null : id); setActive(id); requestAnimationFrame(() => { frames.current[id]?.scrollIntoView({block:"nearest", behavior:"instant"}); }); }}><Maximize2 size={14} />{focused === id ? "Restore size" : "Expand panel"}</button>
                  {layoutEditing && <details className={s.sizeOptions}><summary aria-label={`Size and position ${names[id]}`}>Size & position<ChevronDown size={13} /></summary><div>
                  <label>Window width<select aria-label={`${names[id]} width`} disabled={!desktop} value={size.width} onChange={(event) => resize(id, Number(event.target.value))}>{size.width % DESKTOP_HORIZONTAL_STEP !== 0 && <option value={size.width}>{Number(size.width.toFixed(3))}/12 · custom</option>}{Array.from({ length: (DESKTOP_COLUMNS - MIN_PANEL_WIDTH) / DESKTOP_HORIZONTAL_STEP + 1 }, (_, index) => index * DESKTOP_HORIZONTAL_STEP + MIN_PANEL_WIDTH).map((width) => <option value={width} key={width}>{width}/12{width === 4 ? " · narrow" : width === 8 ? " · wide" : width === 12 ? " · full" : ""}</option>)}</select></label>
                  <label>Window height<input aria-label={`${names[id]} height`} type="number" step="any" min={MIN_PANEL_HEIGHT} max={MAX_PANEL_HEIGHT} disabled={!desktop} value={size.height} onChange={(event) => { if (event.currentTarget.value && event.currentTarget.validity.valid) resize(id, size.width, Number(event.currentTarget.value)); }} /></label>
                  <label>Column<input aria-label={`${names[id]} column`} type="number" step="any" min={1} max={DESKTOP_COLUMNS - size.width + 1} disabled={!desktop} value={(placement?.x ?? 0) + 1} onChange={(event) => { if (event.currentTarget.value && event.currentTarget.validity.valid) { positionPanel(id,Number(event.currentTarget.value)-1,placement?.y ?? 0); } }} /></label>
                  <label>Row<input aria-label={`${names[id]} row`} type="number" min={1} max={10001} step="any" disabled={!desktop} value={(placement?.y ?? 0) + 1} onChange={(event) => { if (event.currentTarget.value && event.currentTarget.validity.valid) { positionPanel(id,placement?.x ?? 0,Number(event.currentTarget.value)-1); } }} /></label>

                  </div></details>}
                </div>
              </details>

              <button className={s.windowControl} aria-label={layoutEditing ? `Hide ${names[id]} from Army layout` : `Collapse ${names[id]}`} onClick={() => minimize(id)}><Minus size={14} /></button>
            </header>
            <div className={s.windowBody} data-window-content={id}>
              {id === "feed" && <div className={s.feedContents}><DesktopComposer joined={joined} join={join} />{[...(demo.notes["army-nova"] ?? []), fanNotes[1], fanNotes[0], fanNotes[2], fanNotes[3]].map((note) => <DesktopPost key={note.id} note={note} />)}<Link className={s.archive} href="/armies/nova/posts">View all posts <ArrowUpRight size={16} /></Link></div>}
              {id === "chat" && <DesktopChat joined={joined} join={join} windowed />}
              {id === "music" && ready && (!design.layout.minimized.includes("music") || layoutEditing) && <ArmyStreamPlayer canEdit={canDesign && !draftOwner}  source={owner.music} full={size.height >= 5} editing={canDesign && musicEditing} edit={() => {if(canDesign && !draftOwner) setMusicEditing(true);}} cancel={() => setMusicEditing(false)} save={(music) => { if(!canDesign || draftOwner) return; saveOwner({...committedOwner,music}, music ? "Music link saved on this device." : "Music removed on this device."); setMusicEditing(false); }} />}
              {id === "board" && <DesktopDiscussions windowed />}
              {id === "stancam" && <StanCam />}
            </div>
            {layoutEditing && <button className={`${s.resizeHandle} ${s.resizeLeft}`} aria-label={`Resize ${names[id]} from left`} aria-describedby="desktop-key-help" title="Drag left to make this window wider"
              onPointerDown={(event) => start(event, id, "resize-left")} onPointerMove={track}
              onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)} onLostPointerCapture={() => { if (gesture.current) finish(false); }}
              onKeyDown={(event) => keys(event, id, true, true)}><span aria-hidden="true" /></button>}
            {layoutEditing && <button className={s.resizeHandle} aria-label={`Resize ${names[id]}`} aria-describedby="desktop-key-help" title="Drag to resize · arrow keys to resize"
              onPointerDown={(event) => start(event, id, "resize")} onPointerMove={track}
              onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)} onLostPointerCapture={() => { if (gesture.current) finish(false); }}
              onKeyDown={(event) => keys(event, id, true)}><span aria-hidden="true" /></button>}
          </section>;
        })}
        {ghost && <div className={s.ghost} data-drop-preview data-blocked={preview?.blocked ? "true" : undefined} aria-hidden="true" style={{ "--panel-left":`calc(${ghost.x / DESKTOP_COLUMNS} * (100% + ${DESKTOP_GAP}px))`, "--panel-top":`${ghost.y * (DESKTOP_ROW+DESKTOP_GAP)}px`, "--panel-width":`calc(${ghost.width / DESKTOP_COLUMNS} * (100% + ${DESKTOP_GAP}px) - ${DESKTOP_GAP}px)`, "--window-height":`${ghost.height * (DESKTOP_ROW+DESKTOP_GAP)-DESKTOP_GAP}px` } as CSSProperties}><span>{preview?.target ? `Swap with ${names[preview.target]}` : preview?.blocked ? "Space occupied" : preview?.constrained ? "Edge reached" : preview?.kind === "move" ? "Place here" : "Resize"}</span></div> }
        {placements.length === 0 && <div className={s.empty}><StanStarIcon size={40} /><h2>{docked.length ? "Your panels are in the dock." : "This Army is taking shape."}</h2></div>}
      </div>
      <section className={s.communityInvite} aria-label="Create your own Army"><StanStarIcon size={30} /><strong>MAKE SOME NOISE.</strong><Link href="/create">Start your own Army <ArrowUpRight size={17} /></Link></section>
      {docked.length > 0 && <nav className={s.dock} aria-label="Minimized Army windows">{docked.map((id) => { const Icon = icons[id];
        return <button key={id} ref={(element) => { dockRefs.current[id] = element; }} aria-label={`Show ${names[id]}`} onClick={() => {
          minimize(id); setFocused(null); setActive(id);
          requestAnimationFrame(() => frames.current[id]?.scrollIntoView({ block: "nearest", behavior: "instant" }));
        }}><Icon size={16} /><span>{names[id]}</span><Plus size={13} /></button>;
      })}</nav>}

    </div>
    {canDesign && draftOwner && <ArmyStyleEditor initial={committedOwner} visible={editorVisible} scope={styleScope} section={styleSection} onScope={setStyleScope} onSection={setStyleSection} onPreview={setDraftOwner} onHide={hideStyle} onCancel={cancelStyle} onSave={commitStyle} />}
  </main>;
}
