import test from "node:test";
import assert from "node:assert/strict";
import { armyViewingLayout, canDesignArmy, saveArmyLayout } from "../src/lib/army-layout-access";
import { parseOwnerDesktop, resizePanel, setPanelMinimized } from "../src/lib/army-desktop";

test("only the owner simulation can design the Army",()=>{
  assert.equal(canDesignArmy("owner"),true);
  for(const role of ["member","visitor","official-artist",null,undefined,"admin",true]) assert.equal(canDesignArmy(role),false);
});
test("collapsing a member view preserves the owner's layout and dimensions",()=>{
  const owner=parseOwnerDesktop(null), original=structuredClone(owner);
  const view=armyViewingLayout(owner.layout,["chat","chat"]);
  assert.deepEqual(view.minimized,["chat"]);
  assert.deepEqual(view.sizes,owner.layout.sizes);
  assert.deepEqual(owner,original);
  view.sizes.chat.width=12;
  assert.deepEqual(owner,original);
});
test("owner-hidden modules stay hidden when a member restores their own view",()=>{
  const layout=setPanelMinimized(parseOwnerDesktop(null).layout,"music",true);
  const collapsed=armyViewingLayout(layout,["chat"]);
  assert.deepEqual(new Set(collapsed.minimized),new Set(["music","chat"]));
  assert.deepEqual(armyViewingLayout(layout,[]),layout);
});
test("members and visitors cannot commit a layout through the save helper",()=>{
  const owner=parseOwnerDesktop(null), original=structuredClone(owner);
  const draft=resizePanel(owner.layout,"chat",{width:7,height:9});
  assert.equal(saveArmyLayout(owner,draft,"member"),null);
  assert.equal(saveArmyLayout(owner,draft,"visitor"),null);
  assert.deepEqual(owner,original);
});
test("saving an owner draft commits geometry without replacing style or source settings",()=>{
  const owner=parseOwnerDesktop(null), original=structuredClone(owner);
  owner.accent="#00ffaa";
  const draft=resizePanel(owner.layout,"chat",{width:7,height:9});
  const saved=saveArmyLayout(owner,draft,"owner")!;
  assert.deepEqual(saved.layout,draft);
  assert.equal(saved.accent,"#00ffaa");
  assert.equal(saved.music,owner.music);
  assert.deepEqual(saved.windows,owner.windows);
  assert.deepEqual(owner.layout,original.layout);
  assert.deepEqual(parseOwnerDesktop(JSON.stringify(saved)),saved);
});
