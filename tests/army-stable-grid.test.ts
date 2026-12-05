import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_DESKTOP, packDesktop, parseDesktop, placePanel, resizePanelInPlace, tidyDesktop, tryPlacePanel, overlaps } from "../src/lib/army-desktop";
import { moveRect } from "../src/lib/army-grid-geometry";

function unchangedOthers(before:typeof DEFAULT_DESKTOP,after:typeof DEFAULT_DESKTOP,id:string) {
  for(const item of packDesktop(before).filter(item=>item.id!==id)) assert.deepEqual(packDesktop(after).find(other=>other.id===item.id),item);
}
test("small overlaps cannot push a tall neighbouring column down",()=>{
  const before=structuredClone(DEFAULT_DESKTOP);
  assert.equal(tryPlacePanel(before,"chat",{x:7.99,y:0}),null);
  assert.deepEqual(before,DEFAULT_DESKTOP);
  const moved=tryPlacePanel(before,"chat",{x:8,y:25.123046875})!;
  unchangedOthers(before,moved,"chat");
  assert.deepEqual(parseDesktop(JSON.stringify(moved)),moved);
});
test("movement snaps to exact adjacent gutters instead of half-row/column steps",()=>{
  const neighbour={x:0,y:0,width:400,height:600},source={x:500,y:700,width:300,height:200};
  const right=moveRect(source,[neighbour],-78,-698);
  assert.equal(right.x,416);assert.equal(right.y,0);
  const below=moveRect(source,[neighbour],-498,-78);
  assert.equal(below.x,0);assert.equal(below.y,616);
});
test("resizing into a neighbour stops at its edge without changing any other rectangle",()=>{
  const wide=resizePanelInPlace(DEFAULT_DESKTOP,"feed",{width:12,height:7});
  assert.equal(wide.sizes.feed.width,8);
  unchangedOthers(DEFAULT_DESKTOP,wide,"feed");
  const taller=resizePanelInPlace(DEFAULT_DESKTOP,"chat",{width:4,height:12});
  assert.equal(taller.sizes.chat.height,4);
  unchangedOthers(DEFAULT_DESKTOP,taller,"chat");
});
test("left resizing preserves its right anchor and cannot steal a neighbouring column",()=>{
  const next=resizePanelInPlace(DEFAULT_DESKTOP,"chat",{width:8,height:4},true);
  assert.equal(next.sizes.chat.width,4);
  unchangedOthers(DEFAULT_DESKTOP,next,"chat");
  const gap=placePanel(DEFAULT_DESKTOP,"chat",{x:8,y:30});
  const resized=resizePanelInPlace(gap,"chat",{width:6.375,height:5.25},true);
  assert.equal(resized.positions!.chat.x,5.625);
  assert.equal(resized.sizes.chat.width,6.375);
  unchangedOthers(gap,resized,"chat");
});
test("Tidy gaps is explicit, preserves sizes/columns, and packs without overlap",()=>{
  const spaced=tryPlacePanel(DEFAULT_DESKTOP,"chat",{x:8,y:30})!;
  const tidy=tidyDesktop(spaced);
  assert.ok(tidy.positions!.chat.y<30);
  assert.deepEqual(tidy.sizes,spaced.sizes);
  for(const item of packDesktop(tidy)) {
    assert.equal(item.x,packDesktop(spaced).find(other=>other.id===item.id)!.x);
    for(const other of packDesktop(tidy)) if(item.id!==other.id) assert.equal(overlaps(item,other),false);
  }
  assert.deepEqual(tidyDesktop(tidy),tidy);
});
