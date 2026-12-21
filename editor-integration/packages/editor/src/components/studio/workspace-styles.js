export const workspaceStyles = `
#studio {
  --ink:var(--editor-foreground,#fafafa);
  --dim: #b8b8be;
  --line:var(--editor-border,#ffffff1c);
  --panel:var(--editor-secondary,#262626);
  --rail:var(--editor-sidebar,#171717);
  --mint:#c4c1ff;
  --gold:var(--mint);
  --active:#393752;
  --gutter:16px;
  --transport:56px;
  --side:clamp(290px,23vw,380px);
  color:var(--ink);
  background:var(--rail);
  height:100dvh;
  display:flex;
  flex-direction:column;
  overflow:hidden;
  font-size:13px;
  scrollbar-width:thin;
  scrollbar-color:#555 transparent;
  -webkit-font-smoothing:antialiased;
}
#studio.hasRigs, #studio[data-page=edit] { --side:clamp(314px,25vw,420px) }
#studio.tuning { --side:clamp(300px,23vw,365px) }
#studio :is(button,select,input) { font-family:inherit; font-variant-numeric:tabular-nums }
#studio button { border-radius:6px; gap:6px }
#studio button svg { width:15px; height:15px }
#studio :is(input,select,button,summary):focus-visible { outline:2px solid var(--mint);outline-offset:-2px }
#studio button:hover:not(:disabled):not(.gold):not(.light):not(#record):not(#tripod):not(.frameHandle) { background-color:#414143;color:#fff }
#studio :is(small,#hint,#scope) { color:var(--dim) }
#studio header {
  display:grid;grid-template-columns:auto auto minmax(0,1fr) auto;
  position:relative;align-items:center;flex:none;z-index:8;
  padding:0 var(--gutter);column-gap:16px;height:auto!important;min-height:52px;
  background:var(--rail);border:0;border-bottom:1px solid var(--line);
}
#studio .displayTools {grid-row:1;grid-column:4}
#studio header .top {grid-column:3}
#studio #monitors .monitor {height:auto;aspect-ratio:16/9}
#studio #monitorGrid .rigCard {min-width:0}
#studio header #setBar .active {background:var(--active);color:#ebeaff}
#studio header #setBar .targetpair:has(.active) {background:var(--active)}
#studio header #setBar .targetpair button+button {color:#fff}
#studio #controlBand #pilotName {color:var(--mint)}
#studio #controlBand #quickPen:not(.on) {background:var(--panel)}
#studio #controlBand #quickPen.on {color:#1b172a}
#studio header #tune:hover:not(:disabled) {background:#dddaff;color:#161624}
#studio #setBar #angleList {z-index:9}
#studio :is(header nav,#returnEditor,.displayTools,header .top,.bar,#controlBand,#tools) {
  background:none;box-shadow:none;border:0;border-radius:0;
  padding:0;gap:4px;min-height:0;
}
#studio header nav {
  position:static;transform:none;width:auto;align-self:stretch;gap:12px
}
#studio header nav::before {
  content:"";height:18px;border-left:1px solid var(--line);margin-right:2px
}
#studio header button, #studio header nav button, #studio #setBar button, #studio header select {
  height:30px;padding:0 9px;color:#e3e3e6;font-size:12px;font-weight:500
}
#studio header #returnEditor {height:32px;padding:0;color:var(--dim)}
#studio header nav button {height:100%;position:relative;padding:0 4px;border-radius:0;color:var(--dim);font-size:13px}
#studio header nav button.on {background:none;color:var(--ink)}
#studio header nav button.on::after {content:"";position:absolute;height:2px;inset:auto 3px -1px;background:var(--mint)}
#studio header .top #setBar {column-gap:4px}
#studio #setBar #addCast {margin-right:8px}
#studio header #setBar #lensOwner {background:var(--panel);color:var(--dim)}
#studio #setBar #lensOwner:not(:disabled) {background:var(--active);color:var(--mint)}
#studio #lensOwner[hidden]+.targetpair {margin-left:4px}
#studio header .top {display:flex;width:fit-content;max-width:100%;margin:auto;flex-wrap:wrap;justify-content:center}
#studio header .push,#studio header .top:not(:has(> :not([hidden],.push))) {display:none}
#studio .displayTools {display:flex;align-items:center}
#studio .displayTools :is(#screenMode,#togglePanel) {width:32px;padding:0}
#studio .displayTools #undo,#studio .displayTools #clay {background:none;font-size:0;gap:0;padding:0;width:32px}
#studio .displayTools #clay.on {color:var(--mint);background:var(--active)}
#studio .displayTools #clay:not([hidden]) {margin-right:10px;position:relative}
#studio .displayTools #clay::after {content:"";position:absolute;right:-7px;height:16px;border-right:1px solid var(--line)}
#studio #screenMode[aria-pressed=true] svg:first-child,
#studio #screenMode[aria-pressed=false] svg:last-child,
#studio #togglePanel[aria-expanded=false] .panelFill { display:none }
#studio header .modes .on,
#studio header .active, #studio header .on { background:#373739;color:white }
#studio header :is(.on,.active) svg,#studio #togglePanel[aria-expanded=true] {color:var(--mint)}
#studio header :is(.targetpair,#details,#leaveReview,#addCast,#clay,#undo) { background:transparent;border:0;margin:0 }
#studio header #setBar { gap:2px;width:auto;justify-content:center }
#studio #setBar #tripod, #studio #tune, #studio #setBar #backToSet, #studio #pinView.ready {background:var(--mint);color:#222035}
#studio #setBar #tripod.fixed, #studio #details.on {background:var(--active);color:#dfddff}
#studio #numCuts, #studio #tuneTag {background:#ffffff13;color:#d8d8dd}
#studio #setBar #tripod {background:#37354c;color:#e2dfff}
#studio #setBar #tripod:hover:not(:disabled) {background:#494664}
#studio #setBar #tripod svg {color:var(--mint)}
#studio #angleList {background:var(--rail); border-color:var(--line)}
#studio #angleList button {background:var(--panel)}
#studio header :is(#editing,#reviewName,#clipName) {padding-inline:6px;font-size:12px}
#studio header #angleList {top:36px}
#studio main {
  width:100%;min-height:0;margin:0;flex:1;display:flex;
  padding:0;flex-direction:column;gap:0;
}
#studio main section {
  display:grid;grid-template-columns:minmax(0,1fr) var(--side);
  grid-template-rows:minmax(0,1fr);gap:0;min-height:0;flex:1;
}
#studio section:has(aside[hidden]) {grid-template-columns:minmax(0,1fr)}
#studio #workspace {display:flex;flex-direction:column;min-height:0!important;min-width:0;gap:0}
#studio #workspace>* {flex:none;position:relative}
#studio #finder {
  display:grid;place-items:center;flex:1 1 0%;min-height:0;
  container-type:size;isolation:isolate;background:#0b0b0c;overflow:hidden;
}
#studio #stage {
  width:min(100cqw, 100cqh * 16 / 9);height:auto;
  aspect-ratio:16/9;border-radius:0;max-height:100%;box-shadow:none
}
#studio #surround {display:none}
#studio.onFloor #surround {
  display:block;position:absolute;inset:0 auto auto 0;height:100%;width:100%;
  cursor:grab;pointer-events:auto;
}
/* Keep a single visible image across the gate. The transparent view canvas
   still supplies the exact recorded crop and receives interaction. */
#studio.onFloor #surround + #stage {background:transparent;outline:none}
#studio.onFloor #surround + #stage #view {opacity:0}
#studio #lensMarks, #studio.onFloor #badge:not(.live) {display:none}
#studio:is(.pointing,.lensPicking) #stage {outline:none}
#studio #badge { left:12px;top:12px;font-size:12px;padding:4px 9px;background:#141414d9 }
#studio.onFloor.pointing #surround {cursor:crosshair}
#studio #inspector #desk #monitors {grid-auto-rows:auto}
#studio header #setBar .targetpair button:first-child {max-width:170px;overflow:hidden;justify-content:flex-start}
@media (min-width:1091px) and (max-width:1500px) {
  #studio.unified:not(.onFloor) header {grid-template-rows:44px auto}
  #studio.unified:not(.onFloor) header .top {grid-column:1/-1;grid-row:2;padding-bottom:8px}
}
#studio #workspace :is(#controlBand,.bar) {z-index:2}
#studio #inspector #tiles .previewTile {height:auto}
#studio #inspector :is(#desk,#trim,#tunePanel) {min-width:0}
#studio #workspace :is(.bar,#controlBand,#tools) {
  width:100%;min-height:var(--row-height,42px);display:flex;background:var(--rail);
  flex-wrap:wrap;gap:6px;padding:6px var(--gutter);border-top:1px solid var(--line);
}
#studio #workspace .bar {--row-height:var(--transport);margin:0}
#studio #workspace #tools {border-top:0;border-bottom:1px solid var(--line)}
#studio #workspace .bar .push {flex:1}
#studio:not(.tuning) #workspace .bar:has(#runner:not([hidden])) .push {display:none}
#studio #workspace #runner {flex:1 1 120px;min-width:90px;padding:0 12px}
#studio #runner #seek {height:4px;background:linear-gradient(90deg,var(--mint) var(--progress),#424247 var(--progress))}
#studio #seek::-webkit-slider-thumb {width:11px;height:11px;box-shadow:none}
#studio #workspace #snap {border:0;background:none}
#studio #timerBox {gap:4px}
#studio #workspace #timer {padding:0 7px}
#studio .bar #clock {color:#c2c2c9;white-space:nowrap}
#studio #workspace #play.light {background:var(--panel);color:var(--ink);font-weight:500}
#studio #workspace #record {padding-inline:15px;background:#e9605c;color:#170909}
#studio #workspace #record:hover {background:#fa8079}
#studio.taking:not(.rehearsal) #workspace #record {background:#b13837;color:#fff}
#studio #workspace #back {padding:0 5px;color:var(--dim)}
#studio #workspace #cameraHelp button {color:var(--dim);padding:0 6px}
#studio #cameraHelp:empty,#studio:not(.onFloor) #cameraHelp {display:none}
#studio #cameraHelp #hint {
  position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);
  max-width:94%;width:max-content;color:var(--ink);font-size:12px;padding:7px 12px;
  border-radius:6px;background:var(--rail);display:none;pointer-events:none
}
#studio #cameraHelp:is(:hover,:focus-within) #hint {display:block}
#studio:is(.taking,.pointing,.pen,:has(#record[hidden])) #cameraHelp {flex:1;text-align:center}
#studio:is(.taking,.pointing,.pen,:has(#record[hidden])) #cameraHelp button {display:none}
#studio:is(.taking,.pointing,.pen,:has(#record[hidden])) #cameraHelp #hint {
  position:static;display:block;transform:none;width:auto;max-width:none;color:var(--dim);
  padding:0;background:none
}
#studio.onFloor:has(#record[hidden]) #workspace .bar .push,
#studio.onFloor:is(.taking,.pointing,.pen) #workspace .bar .push {display:none}
#studio #workspace :is(#scale,#timing,#keyTools) {padding-inline:var(--gutter)}
#studio #workspace :is(.bar,#controlBand,#tools) button {font-size:12px;height:32px;padding:0 10px}
#studio #clock {font-family:inherit;font-variant-numeric:tabular-nums;font-size:12px;padding-inline:5px}
#studio #record {background:#ef655f;color:#200b0c;border:0;font-weight:600}
#studio #record:hover { background:#ff7a73 }
#studio #record svg { fill:currentColor;color:inherit }
#studio :is(#controlBand,#runner,#tuneTrack,#tools,#timing,#keyTools,#assembly,#choices) {margin:0}
#studio #hint {font-size:11px;min-height:0;line-height:16px;text-align:center;padding:0}
#studio #hint:empty, #studio .bar:not(:has(> :not([hidden],.push))) {display:none!important}
#studio #inspector {
  contain:size;min-height:0;min-width:0;margin:0;position:relative;
  background:var(--rail);border:0;border-left:1px solid var(--line);border-radius:0;overflow:auto;scrollbar-width:thin;
  padding:12px;gap:10px;z-index:5;
}
#studio.simple #inspector {padding:0;gap:0}
#studio #inspector>* {flex-shrink:0}
#studio.onFloor #shelf {max-height:none;min-height:138px}
#studio.onFloor #monitorWrap {display:block;background:transparent;border-color:var(--line)}
#studio #monitorGrid.single {grid-template-columns:1fr}
#studio #noTakes {background:none;border:none;gap:4px;min-height:86px;margin:0}
#studio #noTakes svg {width:30px;height:30px;color:#89898d;margin-bottom:3px}
#studio #noTakes b {font-size:13px}
#studio #noTakes small {font-size:12px;line-height:1.6}
#studio #tiles:not(:empty) {display:block;max-height:none}
#studio #inspector strong {font-size:13px;font-weight:600}
#studio #inspector :is(#liveSide #monitorWrap,#stageCast) {padding:16px}
#studio #inspector #shelf>.row {padding:12px 16px 6px}
#studio #inspector #shelf #filters {margin:6px 16px;gap:6px}
#studio #filters button {height:26px;padding:0 9px;border:0}
#studio #inspector #basket {display:flex;align-items:center;min-height:var(--transport);padding:0 16px}
#studio #inspector #basket button {height:34px;background:var(--panel);color:var(--ink);font-weight:500}
#studio #inspector #basket #basketTime {color:var(--dim)}
#studio #inspector #newTake {background:none;border:none;color:var(--mint);padding:0 4px}
#studio #inspector :is(#castHint,.rackFoot small,#instruction) {color:#aaaab2;line-height:1.5}
#studio #monitorWrap #led {background:var(--mint)}
#studio.taking:not(.rehearsal) #monitorWrap #led {background:#ef655f}
#studio #inspector #players button {flex:0 1 auto;min-width:76px;height:32px}
#studio #inspector .tile {margin:0 0 4px;gap:6px}
#studio #inspector #filters button[aria-pressed=true],#studio #inspector .tile.selected {background:var(--active);border-color:transparent;color:#e7e6ff}
#studio #inspector #tiles .removeTile {opacity:.55}
#studio #inspector #tiles .removeTile:is(:focus-visible,:hover) {opacity:1}
#studio #workspace #choices {padding:0 var(--gutter) 12px}
#studio #workspace #tuneTrack,#studio #assembly {border-radius:0;border:0;border-top:1px solid var(--line)}
#studio #workspace #scrub {margin-inline:var(--gutter)}
#studio #workspace #scale {margin-inline:0}
#studio #workspace>#hint {padding-block:4px 8px}
#studio #inspector button:not(.frameHandle,.expand,.removeRig) {font-size:12px}
#studio #inspector :is(#liveSide,#stageCast,.lensRow,.panelFoot,#basket,.group,.row) {border-color:var(--line)}
#studio #inspector #players button.active {background:var(--active);border-color:#585770;color:#e7e6ff}
#studio :is(#assembly,#tuneTrack) {background:var(--rail);border-color:var(--line)}
#studio :is(#choices button,#tuneMore button,#filters button,#players button,#propLine button,#tuneTargets button,#seeRaw) {background:var(--panel);border-color:var(--line)}
#studio button.gold {color:#201f32;background:var(--mint);border-color:transparent}
#studio button.gold:hover:not(:disabled) {background:#dddbff}
#studio #pinView:not(.ready) {color:#dfddff;background:var(--active);border-color:#555371}
#studio #ribbon:not(.moving) {background:#49485e;box-shadow:none}
#studio #pointLayer button:not(.picked)::after {background:var(--mint);border-color:#242337}
#studio #pointLayer button.picked::after {background:white;box-shadow:0 0 0 2px var(--mint)}
#studio #timeHead,#studio #timeHead::before {background:white}
#studio #reel button {background:var(--panel);border-color:var(--line)}
#studio #reel button.on {background:var(--active);color:#efeeff;border-color:var(--mint)}
#studio .lensRow output,#studio #tiles .adjusted,#studio #quickPen {color:var(--mint)}
#studio #tunePanel {display:flex;align-items:stretch;height:100%;padding:15px;gap:12px}
#studio #lensMap {max-height:none}
#studio #assembly {padding:8px 12px;flex:none}
#studio #assembly .row {margin-bottom:5px}
#studio #assembly #reel {padding-bottom:2px}
#studio #assembly #reel button {height:52px}
#studio #choices {gap:6px}
#studio #choices button {padding:8px 10px;height:54px;gap:8px}
#studio #scrub {margin-top:6px}
#studio #timing,#studio #keyTools {flex-wrap:wrap}
#studio .rigCard.enlarged {z-index:20}
#studio .frameLayer button.frameHandle {padding:0}
#studio .frameLayer button.frameHandle svg {width:88%;height:88%}
@media(max-width:1220px) {
  #studio {--gutter:12px}
  #studio header {column-gap:10px}
  #studio header button,#studio header nav button,#studio #setBar button {padding-inline:6px;gap:4px}
  #studio header #returnEditor {padding-inline:8px}
  #studio header #setBar button {font-size:12px}
  #studio #choices small {display:none}
  #studio #choices button {height:38px;justify-content:center}
}
@media(max-width:1090px) {
  #studio header .top {grid-column:1/-1;grid-row:2;margin:0 auto;padding-block:4px}
  #studio header .displayTools {margin-left:auto}
  #studio header {grid-template-rows:44px auto;min-height:44px}
  #studio header .top {border-top:1px solid var(--line);width:100%;justify-content:center}
  #studio #workspace #runner {padding-inline:6px}
  #studio #workspace .bar {gap:3px}
  #studio #scope {display:none}
}
@media(max-width:900px) {
  #studio main section {grid-template-columns:minmax(0,1fr);position:relative}
  #studio #inspector {position:absolute;top:0;right:0;bottom:0;width:min(var(--side),95%);box-shadow:0 6px 28px #0006}
  #studio #workspace :is(.bar,#controlBand,#tools) button {padding-inline:7px}
}
@media(max-height:760px) {
  #studio {--transport:50px;--gutter:12px}
  #studio #choices button {height:38px;justify-content:center}
  #studio #choices small,#studio:not(.onFloor):not(.dubbing) #hint {display:none}
  #studio #assembly #reel button {height:42px}
  #studio #assembly {padding:5px 9px}
  #studio #tuneTrack {padding:5px 10px}
}
@media(max-width:680px) {
  #studio header #returnEditor {font-size:0;gap:0;padding:0 2px}
  #studio header {column-gap:5px}
  #studio header nav {gap:3px}
  #studio header nav::before {display:none}
  #studio .displayTools :is(#undo,#clay,#togglePanel,#screenMode) {width:25px}
  #studio .displayTools #clay:not([hidden]) {margin-right:0}
  #studio .displayTools #clay::after {display:none}
  #studio #workspace #runner {order:-1;flex-basis:100%;height:18px}
  #studio #workspace .bar {justify-content:center}
  #studio #workspace #record {padding-inline:9px}
  #studio #clock {padding:0}
  #studio #setBar {gap:1px}
  #studio #setBar button {padding-inline:5px}
  #studio #angleList {right:auto;left:50%;transform:translateX(-50%)}
  #studio #choices button {font-size:12px;white-space:normal;height:auto}
  #studio #choices button svg,#studio #choices small {display:none}
  #studio #hint {max-width:100%;white-space:normal}
  #studio #timerBox {gap:2px}
  #studio .bar .push {display:none}
  #studio #controlBand {gap:2px}
  #studio #assembly .row {flex-wrap:wrap}
}
@media(max-height:540px) {
  #studio main {overflow:auto;scrollbar-width:thin}
  #studio #finder {min-height:150px}
  #studio section {min-height:fit-content}
  #studio #workspace {overflow-y:auto}
}
`
