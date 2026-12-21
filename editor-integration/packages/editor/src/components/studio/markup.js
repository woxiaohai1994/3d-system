export const markup = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>栎庭 · 运镜片场</title><link rel="icon" href="data:,"><style>:root{--gray50:#fdfdfd;--gray100:#fafafa;--gray200:#dbdbdb;--gray300:#bdbdbd;--gray400:#9e9e9e;--gray500:#808080;--gray600:#6a6a6a;--gray700:#555555;--gray800:#404040;--gray900:#2b2b2b;--gray950:#181818;--gold100:#fffeeb;--gold200:#fffac5;--gold300:#f6eca9;--gold400:#e9d990;--gold500:#dcc478;--gold600:#c69c54;--gold700:#a87037;--gold800:#844b21;--gold900:#5e300d;--red100:#fff3eb;--red200:#ffd9be;--red300:#ffbf91;--red400:#ff9165;--red500:#f45143;--red600:#e42d20;--red700:#c3180e;--red800:#9e0600;--red900:#6b0300;}
*{box-sizing:border-box}[hidden]{display:none!important}:root{color-scheme:dark;--ink:#f1f2ef;--dim:#acb1b5;--gold:#f4d78d;--mint:#82dec9;--line:#343739;--panel:#232627}
body{margin:0;background:#131516;color:var(--ink);font:14px/1.55 system-ui,"PingFang SC",sans-serif;user-select:none}
header,nav,.brand,button,a,.line,.row,.modes,label,label span,.shot,em{display:flex;align-items:center;gap:8px}
header,.row{justify-content:space-between}header{background:#191b1c;height:62px;padding:0 2.5vw;border-bottom:1px solid var(--line)}
.brand{font-size:19px;letter-spacing:1px}.brand svg{width:25px;height:25px;color:var(--gold)}small,a,#hint,#scale{color:var(--dim);font-size:12px;letter-spacing:0;font-weight:400}
nav{position:absolute;left:50%;transform:translateX(-50%)}button,a,select,input{background:none;color:#dadede;font:inherit;cursor:pointer;height:34px;border:0;padding:0 11px;border-radius:7px;white-space:nowrap;justify-content:center;text-decoration:none;transition:background .12s}button:hover,a:hover,select:hover{background:#35393b;color:white}button:disabled{opacity:.38;pointer-events:none}a{color:var(--dim);font-size:13px}
svg{width:16px;height:16px;stroke-width:1.85;flex:none}nav button{font-size:15px;padding:0 20px}button.on,nav button.on{background:#413a28;color:var(--gold)}button.gold{background:var(--gold);font-weight:650;color:#251d0b}button.gold:hover{background:#ffe7b0}.light{background:#eeeeeb;color:#171918;font-weight:600}.light:hover{background:#ddd;color:black}
main{width:min(96%,max(885px,calc((100dvh - 308px)*2.45)),1780px);margin:auto;padding-bottom:28px}.push{flex:1}.top{min-height:64px;flex-wrap:wrap;padding:8px 0}.border,.group button,#roleTools button,#trim .line button,#presets button,#keyTools button,#ab button,#cancel,#split{border:1px solid #404547}
.modes{padding:3px;background:#232628;border-radius:9px;gap:3px}.modes button{height:31px}.modes button.on{color:white;background:#494a47;box-shadow:0 1px 4px #0004}.modes button.on svg{color:var(--gold)}
section{display:grid;grid-template-columns:minmax(0,1fr) clamp(276px,24%,350px);gap:22px}#workspace{min-width:0}
#stage{position:relative;border-radius:12px;overflow:hidden;background:#1c1f20;aspect-ratio:16/9}canvas{display:block;touch-action:none}#view,#paths,#pins{position:absolute;inset:0;width:100%;height:100%}#view{cursor:grab}#view:active{cursor:grabbing}#paths,#pins{pointer-events:none}#pins button{position:absolute;transform:translate(-50%,-50%);background:var(--tone);color:#182122;padding:0 11px;height:31px;border-radius:20px;box-shadow:0 2px 6px #0005;font-weight:650;pointer-events:auto;touch-action:none;cursor:grab}#pins button.on{outline:2px solid white;outline-offset:2px}
#badge,#notice,#meters,#guide,#cancelPick,#reopen{position:absolute;color:white;background:#121516df;backdrop-filter:blur(8px);padding:7px 12px;border-radius:8px;pointer-events:none;font-size:13px}
#badge{left:12px;top:12px}#badge:before{content:"";display:inline-block;width:7px;height:7px;background:var(--gold);border-radius:50%;margin-right:8px}#badge.live:before{background:#ff755e}#meters,#cancelPick{top:12px;right:12px}#notice,#guide{left:50%;transform:translateX(-50%);text-align:center}#notice{top:16%;z-index:4}#guide{bottom:8%;padding:13px 22px}#guide b{display:block;font-size:16px;margin-bottom:3px}#guide span{color:#c7cbca}
#navigator,#reopen{position:absolute;right:12px;bottom:12px;width:clamp(158px,18vw,236px);background:#121516ed;border:1px solid #fff3;border-radius:10px;padding:5px;box-shadow:0 4px 18px #0003;z-index:2}
#navigator.big{width:min(51%,440px)}#navigator span{font-size:12px;flex:1;margin-left:6px}#navigator .line{gap:0}#navigator button{padding:0 5px;height:26px}#navigator svg{width:14px}#map{width:100%;aspect-ratio:1.55;cursor:crosshair;border-radius:6px}#reopen,#cancelPick{width:auto;pointer-events:auto}
aside{display:flex;flex-direction:column;gap:16px;min-width:0;background:#1a1c1e;border:1px solid #2e3133;border-radius:12px;padding:15px;overflow:auto;contain:size;scrollbar-width:thin}
strong{font-size:15px}.row{margin-bottom:10px}.empty{padding:20px 8px;text-align:center;background:#202324;border-radius:9px;border:1px dashed #393e40;color:#bfc4c5;font-size:13px;line-height:1.9}
.group,#library{margin-top:17px;padding-top:16px;border-top:1px solid var(--line)}#library{margin-top:0;min-height:140px}
aside button,#keyTools button{font-size:13px;height:32px;padding:0 9px}aside small{display:block;margin-top:6px}#actors .row small{margin:0}label{font-size:13px;color:#d9dada;margin:8px 0}select,input{background:#2c3032;min-width:0}label select{flex:1;margin-left:auto}label input{width:76px;cursor:text;margin-left:auto;background:#282b2d;color:white;font-variant-numeric:tabular-nums}
#holder{max-width:68%}#cast{display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:6px;max-height:210px;overflow:auto}#cast button{background:#25292a;height:42px;border:1px solid transparent}#cast button.on{border-color:var(--gold)}em{height:23px;min-width:23px;padding:0 4px;background:var(--tone);font:600 12px system-ui;justify-content:center;color:#192321;border-radius:50%}#roleTools{margin-top:10px}#removeActor{margin-left:auto}#removeActor:hover,#del:hover,.trash:hover{color:#ff9b88}
#presets,#ab{margin:8px 0 12px}#presets,.ranges,#moveClip,#trim .line{gap:5px}#presets button,#trim .line button,#ab button{flex:1;padding:0 6px}
#targets button{padding:0 6px;color:var(--gold)}#targets select{max-width:calc(100% - 76px)}
.shot{position:relative;margin-bottom:8px;background:#222628;padding:5px;border:1px solid transparent;border-radius:9px;gap:3px}.shot.on{border-color:#d2b674;background:#373328}.shot img{width:40%;aspect-ratio:16/9;object-fit:cover;border-radius:5px}.shot button:first-child{justify-content:start;flex:1;min-width:0;padding:0;height:auto;text-align:left}.shot span{overflow:hidden;text-overflow:ellipsis}.shot small{font-size:11px;margin:2px 0 0}.shot .trash{padding:4px;color:var(--dim)}
.bar{min-height:56px;flex-wrap:wrap;padding:8px 0}.bar button{height:36px}#record{color:#ffc4b6;border:1px solid #995849;background:#442b27}#record svg{fill:#ff836c;color:#ff836c;width:12px}#clock,#sequence{font:13px ui-monospace,monospace;color:#d1d6d7;white-space:pre}
#hint{min-height:22px}#scrub{position:relative;height:34px;margin:12px 6px 0;background:#242729;border-radius:6px;cursor:pointer;touch-action:none}
#tracks{position:absolute;inset:0;overflow:hidden;border-radius:inherit;display:flex;flex-direction:column}
.lane{flex:1;color:var(--tone);display:flex;align-items:center;padding-left:9px;position:relative;font-size:12px;white-space:pre;border-bottom:1px solid #17191a;isolation:isolate}.lane i{position:absolute;inset:0 auto 0 0;background:var(--tone);opacity:.18;z-index:-1}
#needle{position:absolute;height:calc(100% + 8px);top:-4px;background:white;width:2px;pointer-events:none}#needle:before{content:'';position:absolute;top:0;left:-4px;border-top:7px solid white;border-left:5px solid transparent;border-right:5px solid transparent}
.mark{position:absolute;transform:translate(-50%,-50%);top:50%;padding:0;width:22px;height:28px;cursor:ew-resize;z-index:1;touch-action:none}.mark:before{content:'';width:10px;height:10px;background:#202628;border:2px solid var(--gold);transform:rotate(45deg)}.mark.on:before{background:var(--gold)}.mark.on{background:none}
#scale{justify-content:space-between;font-size:11px;margin:6px 1px}#keyTools{flex-wrap:wrap;margin-top:9px;gap:6px}
.ranges input{min-width:46px;width:100%}.ranges label{min-width:0;white-space:nowrap;flex:1;gap:5px}#insert{width:100%;margin-top:11px}#moveClip{margin-top:8px}
#assembly{margin-top:14px;padding:13px;background:#1b1e20;border-radius:12px}
#reel{display:flex;gap:6px;overflow-x:auto;padding:0 0 6px}#reel button{min-width:126px;height:64px;position:relative;overflow:hidden;background:#273031;border:1px solid #414849;text-align:left;justify-content:start;padding:0 10px;gap:9px}#reel button.on{border-color:var(--gold);color:var(--gold);background:#433a28}#reel img{height:40px;width:50px;object-fit:cover;border-radius:4px}#reel small{display:block}#reel i{position:absolute;top:0;bottom:0;width:2px;background:white}
dialog{background:#222729;color:white;border:1px solid #505552;border-radius:14px;padding:24px}dialog::backdrop{background:#0009}progress{display:block;margin:15px}
@media(max-width:1020px){section{gap:12px;grid-template-columns:minmax(0,1fr) 260px}aside{padding:11px}.top{gap:5px}.top button,.bar button{padding:0 7px;font-size:13px}.brand small{display:none}#navigator{width:172px}}
@media(max-width:820px){header{height:52px}nav{gap:1px}nav button{padding:0 8px;font-size:13px}section{display:flex;flex-direction:column}aside{contain:none;overflow:visible}#shots{display:grid;grid-template-columns:1fr 1fr;gap:6px}.top{min-height:54px}#actors,.group{margin:0}#library{min-height:0}#keyTools{margin-top:4px}#navigator{width:148px}.bar{gap:4px}#clock{font-size:11px}}
@media(max-width:600px){header a{font-size:11px;gap:0;padding:2px}.brand{font-size:0}nav{left:43%}main{width:94%}.top .line{flex-wrap:wrap}.top .push{display:none}#undo{margin-left:auto}#undo svg,#clay svg,#export svg,nav svg{display:none}#stage{overflow:visible}#view{border-radius:9px}#guide{font-size:11px;white-space:nowrap;padding:6px 11px}#guide b{font-size:13px}#badge{font-size:11px;top:5px;left:6px}#navigator{width:120px;bottom:6px;right:6px}#mapName{font-size:10px!important}#navigator.big{width:70%}#shots{display:block}#keyInfo{width:100%}.bar .push{display:none}#save{margin-left:auto}#methods{width:100%}#methods button{flex:1}#back{padding:0 4px}#clock{letter-spacing:-.5px}#assembly .line{gap:4px}#moviePlay,#split{font-size:12px;padding:0 6px}#reel button{min-width:120px}.empty{padding:10px 4px}}
@media(min-width:821px){
 main{width:min(96%,max(884px,calc((100dvh - 352px) * 2.38)),1780px)}
 body[data-page=edit] main{width:min(96%,max(870px,calc((100dvh - 464px)*1.777 + 298px)),1640px)}
 body[data-page=edit] #assembly{margin-top:8px;padding:8px 12px}
 body[data-page=edit] #assembly .row{margin-bottom:6px}
 body[data-page=edit] #scale{margin:2px 0}
 body[data-page=edit] #reel button{height:54px}
 body[data-page=edit] #keyTools{margin-top:4px}
 body[data-page=edit] .bar{min-height:48px;padding:6px 0}
 body[data-page=edit] #stage{border-radius:9px}
}
#notice{top:auto;bottom:9%;font-size:12px;white-space:nowrap;max-width:96%;text-overflow:ellipsis;overflow:hidden}

#combo{color:#eccd87;font-size:12px;max-width:28vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#resume{width:100%;flex-shrink:0;color:var(--gold)}
#desk{flex:none}
#desk .row{margin-bottom:7px}#desk .row small{margin:0}
#syncTime{color:var(--mint);font-variant-numeric:tabular-nums;margin-right:auto}
#fold{height:26px;color:#cad0cf;padding:0 4px}
#actions{justify-content:space-between}
#intent button{height:27px;padding:0 14px}
#startCuts{border:1px solid #884d43;color:#ffb2a2;background:#412a27;gap:6px;font-weight:600;padding:0 12px}
#startCuts svg{width:11px;fill:#ff7b69;color:#ff7b69}
#instruction{font-size:12px;color:#c0c5c3;margin:7px 0 9px}
#monitors{display:grid;grid-template-columns:1fr 1fr;gap:7px}
#monitors .monitor{aspect-ratio:16/9;height:auto;position:relative;display:block;background:#101113;overflow:hidden;padding:0;border:2px solid transparent;border-radius:8px;width:100%;min-width:0}
.monitor canvas{width:100%;height:100%;position:absolute;inset:0;pointer-events:none}
.monitor span{background:linear-gradient(transparent,#050605d9);display:flex;align-items:center;gap:6px;padding:15px 6px 5px;position:absolute;inset:auto 0 0;font-size:12px;color:white;line-height:1.2;text-shadow:0 1px 4px #000}
.monitor em{background:#101216cf;border-radius:4px;font:600 11px system-ui;color:white;min-width:18px;height:18px}
#monitors .monitor.on{border-color:var(--gold)}
#monitors .monitor.on em{background:var(--gold);color:#282415;text-shadow:none}
#monitors .monitor.on:after{content:'主画面';position:absolute;top:5px;right:6px;background:#151614da;color:var(--gold);font-size:10px;padding:1px 6px;border-radius:4px}
#monitors .monitor:hover{border-color:#ffedbd}
body.cutting #monitors .monitor.on{border-color:#ff7763}body.cutting #monitors .monitor.on:after{content:'正在切播';background:#ab3628;color:#fff}
#monitors .monitor.off canvas{opacity:.22}
#monitors .monitor.off:after{content:attr(data-limit);position:absolute;top:8px;left:5px;background:#101315f0;color:#ddd;font-size:10px;padding:2px 4px;border-radius:4px}
#monitors .monitor:disabled{opacity:.77;cursor:default}
#desk #pages{margin:6px 0 0}#pages button{font-size:12px;height:24px}
#join{margin-top:8px}#join select{flex:0 1 40%;font-size:12px;height:32px;padding:0 4px}
#join #insert{margin-top:0;flex:1;background:var(--gold);color:#251d0b;border:0}
#trim .row{margin-bottom:3px}
#trim{border-top:1px solid #34393a;padding-top:9px}
#trim #all{height:24px;color:var(--mint)}
.ranges label{margin:3px 0 7px}
#liveStrip{display:flex;gap:2px;height:34px;margin:1px 0 8px;background:#1c1e20;overflow:hidden;border-radius:6px}
#liveStrip span{background:#295055;color:#c0ece3;padding:6px 0;min-width:2px;text-align:center;overflow:hidden;white-space:nowrap;font-size:12px}
#liveStrip span:last-child{background:#813c31;color:#ffe8d9}
#elapsed{color:var(--mint);font-variant-numeric:tabular-nums}
body[data-page=edit] #reel{gap:0;padding-top:2px}
body[data-page=edit] #reel button{flex-basis:0;min-width:113px;padding:0 7px;gap:6px}
#reel .seam{position:relative;z-index:1;display:block;width:12px;flex:none;cursor:ew-resize;touch-action:none}
.seam:before{content:'';position:absolute;inset:6% 4px;background:#5b6768;border-radius:4px}
.seam:after{content:'';position:absolute;top:41%;left:2px;width:8px;height:8px;background:var(--gold);transform:rotate(45deg);border:1px solid #242729}
.seam:hover:before,.seam.dragging:before{background:var(--gold)}
#rollHint{display:block;margin-top:1px}
body.cutting #scrub{pointer-events:none}body.cutting #reel{opacity:.52;pointer-events:none}
body.cutting #play{background:#fff2dd}
body[data-page=edit] aside{gap:12px}
body[data-page=edit] #library{order:1;min-height:0;margin:0;padding:0;border:0;flex:none}
body[data-page=edit] #trim{order:2}
body[data-page=edit] #libTitle{font-size:13px}
@media(min-width:821px){
 body[data-page=edit] main{width:min(96%,max(895px,calc((100dvh - 472px)*1.777 + 428px)),1710px)}
 body[data-page=edit] section{grid-template-columns:minmax(0,1fr) clamp(336px,34%,434px);gap:16px}
 body[data-page=edit] aside{padding:11px 13px}
 body[data-page=edit] #navigator{width:min(28%,215px)}
 body[data-page=edit] #navigator.big{width:56%}
 body[data-page=edit] #keyTools{gap:4px}body[data-page=edit] #keyTools button{padding:0 6px}
 body[data-page=edit] #workspace{min-height:513px}
 body[data-page=edit] #assembly{margin-top:10px}
 body[data-page=edit] #mapName{white-space:nowrap}
}
@media(min-width:821px) and (max-height:805px){
 body[data-page=edit] #workspace{min-height:461px}
 body[data-page=edit] .top{min-height:48px;padding:5px 0}
 body[data-page=edit] #keyInfo{display:none}
 body[data-page=edit] #rollHint{display:none}
 body[data-page=edit] main{padding-bottom:7px}
 body[data-page=edit] #monitors{gap:4px}
 body[data-page=edit] #desk .row{margin-bottom:3px}
 body[data-page=edit] aside{gap:6px}
 body[data-page=edit] #trim button{height:28px}
 body[data-page=edit] #desk #instruction{margin:5px 0}
 body[data-page=edit] #moveClip,body[data-page=edit] #join{margin-top:4px}
}
@media(max-width:820px){
 body[data-page=edit] aside{gap:10px}
 #monitors{grid-template-columns:repeat(3,1fr)}
 body[data-page=edit] #library{max-height:210px;overflow-y:auto}
 #combo{display:none}
 body[data-page=edit] #assembly>.row{flex-wrap:wrap}
}
@media(max-width:560px){#monitors{grid-template-columns:1fr 1fr}#scope{display:none}#elapsed{font-size:11px}body[data-page=edit] .top{gap:4px}#join #insert{font-size:12px}}
#liveStrip span{flex:0 1 0;min-width:24px;text-overflow:ellipsis;line-height:22px;font-variant-numeric:tabular-nums}
#monitors .monitor.off:after{left:3px;right:auto;line-height:1.25}
body[data-page=edit] #trim{flex:none}
body[data-page=edit] .line #elapsed{white-space:nowrap}
@media(min-width:821px){
 body[data-page=edit]:not(.cutting) #monitors:has(.monitor:nth-child(5)){grid-template-columns:repeat(3,minmax(0,1fr))}
 body[data-page=edit]:not(.cutting) #monitors:has(.monitor:nth-child(5)) .monitor span{font-size:11px;padding:10px 3px 2px;gap:3px}
 body[data-page=edit]:not(.cutting) #monitors:has(.monitor:nth-child(5)) .monitor.on:after{font-size:10px;top:2px;right:2px;padding:0 2px}
 #desk:has(.monitor:nth-child(5)) #pages{margin-top:2px}
}
@media(min-width:821px) and (max-width:940px){body[data-page=edit] main{width:97%}body[data-page=edit] #keyInfo{display:none}}
@media(max-width:560px){
 body.cutting #hint{font-size:11px}
 body.cutting #liveStrip{height:27px}
 body.cutting #liveStrip span{padding:2px 0}
 body.cutting #finishCuts,body.cutting #abort,body.cutting #play{padding:0 7px;font-size:12px}
}

body:not([data-page=edit]) main{width:min(96%,max(974px,calc((100dvh - 399px)*2.38)),1760px)}
body:not([data-page=edit]) section{grid-template-columns:minmax(0,1fr) clamp(288px,25%,356px);gap:16px}
body:not([data-page=edit]) header{height:54px}
body:not([data-page=edit]) .top{min-height:53px}
body:not([data-page=edit]) #workspace{min-height:480px}
body:not([data-page=edit]) .bar{min-height:47px;padding:5px 0}
#tools,#timing{gap:6px;flex-wrap:wrap;font-size:13px}
#tools{padding:5px 7px;background:#1e2224;border-radius:10px;margin-bottom:8px}
#tools button,#tools select,#timing button{height:30px;padding:0 9px;background:#303538}
#tools button:hover,#timing button:hover,#selectGift:hover{background:#44494b}
#tools #stamp{color:var(--gold);background:#40392b}
#tools #stamp.pending,#tools #pen.on{background:var(--gold);color:#241d0d}
#tools #revert{color:#e0d7bf}
#tools #active{margin:0 4px;color:var(--mint);font-size:14px}
#tools #pen{background:#24433e;color:#99f2dd;font-weight:600}
#tools select{width:104px;font-size:12px}
#timing{margin-top:4px;gap:8px}
#timing label{margin:0;gap:5px;font-size:12px}
#timing input{width:64px;padding:0 4px 0 7px;height:29px;font-size:13px}
#timing input:disabled{opacity:.47}
#timing #spanSec{color:var(--gold)}
#timing button{height:25px;font-size:19px}
#timing #pointTime{width:64px}
#tools + #stage{isolation:isolate}
#presets{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
#presets button.on,#selectGift.on{background:#40382a;border-color:var(--gold);color:var(--gold)}
#presets button:last-child{grid-column:span 3}
#selectGift{color:#edc78d;background:#44372a;min-width:76px}
#fitLabel input{margin:0;width:16px;height:16px;accent-color:var(--gold)}
#fitLabel{color:#cbcecf;font-size:12px}
#moveBar{left:0;position:absolute;top:-7px;height:7px;min-width:8px;background:#e5c782;border-radius:4px;cursor:grab;touch-action:none}
#moveBar:hover{background:white}
#scrub{margin-top:16px}
#keyTools{margin-top:5px}
#hint{line-height:1.5}
body.pen #view,body.pen #map{cursor:crosshair}
body.pen #pins button{pointer-events:none}
#notice{z-index:6;top:50px;bottom:auto}
#guide{pointer-events:none}
body:not([data-page=edit]) aside{padding:14px;gap:10px}
body:not([data-page=edit]) #library{min-height:120px;flex-shrink:0}
#keyInfo{font-size:11px}
#marks .mark{height:23px;width:16px}
#marks .mark:before{width:9px;height:9px;padding:0;flex:none}
#marks .mark.on{z-index:2}
#keyTools button{height:29px}
#mapName{white-space:nowrap}
#reopen{z-index:4}
@media(max-width:1050px){body:not([data-page=edit]) main{width:96%}#tools{gap:4px}#tools button{padding:0 6px}#timing{gap:5px}}
@media(max-width:820px){body:not([data-page=edit]) #workspace{min-height:0}#tools .push,#timing .push{display:none}#tools{gap:5px}#timing{gap:5px}#tools button,#tools select{font-size:12px;height:28px}#tools #stamp{margin-left:auto}#keyInfo{width:100%}#timing input{width:55px}#navigator.big{width:min(65%,430px)}#combo{display:none}}
@media(max-width:560px){.brand small{display:none}#tools #active{font-size:12px}#guide{max-width:95%;overflow:hidden;white-space:normal}#timing label{font-size:11px}#timing #pointTime{width:53px}#tools #clearPath{font-size:11px}#tools select{width:88px}#timing button{padding:0 5px}#edit .line{flex-wrap:wrap}#mapName{font-size:10px}#keyTools button{font-size:11px;padding:0 6px}#navigator{right:4px;bottom:5px;width:115px}#tools #revert{margin-left:0}.bar button{font-size:12px;padding:0 6px}}
#plantBtn{font-size:13px;border:1px solid #42554b;color:#bdedcd;background:#23372e;min-width:76px}
#plantBtn.on{background:#40382a;border-color:var(--gold);color:var(--gold)}
#propHint{margin-top:0}
#tools #active{max-width:88px}
body[data-page=edit] #timing{margin:0;gap:5px}
body[data-page=edit] #timing input{height:24px}
body[data-page=edit] #timing #keyLabel{margin-left:0}
@media(min-width:821px){body[data-page=edit] main{width:min(96%,max(890px,calc((100dvh - 505px)*1.777 + 428px)),1710px)}}
@media(max-height:820px) and (min-width:821px){body[data-page=edit] header{height:49px}body[data-page=edit] #workspace{min-height:427px}body[data-page=edit] #assembly{margin-top:6px}body[data-page=edit] .top{min-height:47px}}

#takes{gap:4px;border-radius:9px;padding:3px;background:#20282a;margin-right:5px}
#takes button{height:29px;font-size:13px;font-weight:600;color:#98decf}
#takes #takeover{background:#305247;color:#baf6de;padding-inline:15px}
#takes button:hover,#takes #takeover:hover{background:#47756b;color:white}
#punch{font-size:13px;line-height:1.55;min-width:0}
#punch .row{margin-bottom:3px}
#punch strong{font-size:15px}
#punch p{color:#c8d0cf;margin:10px 0;line-height:1.65}
#punch .wide{width:100%;margin-top:8px;min-height:35px}
#punch button:not(.gold):not(.on){background:#30363a}
#punch button:not(.gold):not(.on):hover{background:#40494c}
#punch #dropDub{color:#ffc3b6;background:none}
#punch .stretch{gap:6px;margin-top:8px;flex-wrap:wrap}
#punch .stretch button,#compare button{flex:1}
#punch #compare{margin-top:11px}
#punch .on{background:#3f493c;color:#ffdc8a}
#punch #policy{padding-top:14px;margin-top:14px;border-top:1px solid #393e40}
#punch .policy{display:block;text-align:left;height:auto;width:100%;white-space:normal;margin-top:7px;padding:8px 10px;border:1px solid transparent;border-radius:9px}
#punch .policy.on{background:#353126;border-color:#cdb272}
#punch .policy b:before{content:'○';margin-right:7px}
#punch .policy.on b:before{content:'●'}
#punch small{margin:1px 0;font-size:12px;color:#bac3c3}
#punch #impact{margin-top:12px}
#punch #elapsedDub,#durations{font-variant-numeric:tabular-nums;font-size:14px;margin-top:12px;padding:11px;color:#a9edd9;background:#222c2c;border-radius:7px}
#dubOwner{color:var(--gold);font-variant-numeric:tabular-nums}
#punch #syncSaved input{height:16px;width:16px;margin:0;accent-color:var(--gold)}
#punch .legend{gap:18px;color:#d1d9d6;margin-top:12px;font-size:12px}
.legend span:before{content:'';display:inline-block;width:24px;vertical-align:middle;margin-right:6px;border-top:2px dashed #ffcf79}
.legend span+span:before{border-top:3px solid #5bf3d4}
#punch .ranges input{width:64px}
#punch input{padding:0 5px}
#punch #rateSec{width:65px}
#punch #finishTail{color:#c7cecd}
#punch #changeText{font-size:12px}
#punch #keepDub{height:39px}
body.dubbing #pins button{pointer-events:none}
body.dubbing #scrub{margin-top:20px!important;cursor:crosshair;pointer-events:auto}
body.dubbing #keyTools,body.dubbing #assembly,body.dubbing #tools{display:none!important}
body.dubbing #workspace{min-height:547px!important}
body.dubbing #hint{min-height:22px}
body.dubbing #stage{outline:1px solid #a1d4bf66}
body.dubbing:not([data-page=edit]) #navigator{width:clamp(189px,20vw,265px)}
body.dubbing:not([data-page=edit]) #navigator.big{width:min(59%,495px)}
body.dubbing #needle{z-index:5}
body.dubbing #clock{font-size:13px}
#region{position:absolute;top:-4px;bottom:-4px;border:2px solid #f6cf80;border-radius:6px;background:#f6cf8035;z-index:3;min-width:3px}
#region span{position:absolute;top:-5px;bottom:-5px;width:12px;background:#f8d997;left:-6px;border:1px solid #342d1e;border-radius:4px;cursor:ew-resize;touch-action:none}
#region span:before{content:'';position:absolute;top:32%;height:36%;border-left:2px solid #4c4030;left:4px}
#region span+span{left:auto;right:-6px}
#region:not(.selecting) span{display:none}
#region.updated{border-color:#74f1cf;background:#74f1cf26}
#region.selecting{cursor:crosshair}
#region b{display:none}
#region.selecting b{display:grid;place-items:center;position:absolute;left:50%;top:-17px;transform:translateX(-50%);background:#f8d997;color:#362917;width:26px;height:16px;border-radius:5px 5px 0 0;cursor:grab;font:600 15px/14px sans-serif;touch-action:none}
@media(max-width:1020px){#takes{gap:2px}#takes button,#takes #takeover{padding:0 7px}body.dubbing #workspace{min-height:490px!important}}
@media(max-width:820px){body.dubbing #workspace{min-height:0!important}body.dubbing aside{margin-top:0}#punch{width:100%}body.dubbing:not([data-page=edit]) #navigator{width:130px}body.dubbing #hint{line-height:1.6}body.dubbing #mapName{font-size:10px}body.dubbing #badge{max-width:78%;font-size:11px}body.dubbing #notice{top:36px}}

:root{--mint:#8ee3c9;--gold:#f3d49b}
body{background:#111314}
header{padding:0 3vw;background:#17191a}
header nav{background:#101213;border:1px solid #303335;padding:4px;border-radius:12px;gap:3px}
header nav button{font-size:14px;height:32px;padding-inline:16px;color:#afb4b6}
header nav button.on{background:#313639;color:#fff}
header nav button.on svg,.brand svg{color:var(--mint)}
.brand small{border-left:1px solid #45494b;padding-left:12px;margin-left:4px;font-size:14px}
#numCuts{padding:1px 6px;background:#305448;color:var(--mint);border-radius:5px;font-size:11px}
#details{color:var(--mint);background:#1d302a}
#details:hover{background:#294439}
.simple main{width:min(94%,max(950px,calc((100dvh - 292px)*1.78 + 329px)),1630px)}
.simple section{grid-template-columns:minmax(0,1fr) clamp(282px,25%,337px);gap:22px}
.simple #workspace{min-height:0}
.simple .top{min-height:70px;gap:8px}
.simple .top button,.simple .top select{height:32px;font-size:13px}
#kindCaption{color:var(--mint);background:#20342e;font-size:12px;padding:3px 8px;border-radius:5px}
.review #kindCaption{color:#f3d49b;background:#382f20}
.rolling #kindCaption{color:#ffbda9;background:#482e24}
#takeName{font-weight:550;margin-right:7px;font-size:16px}
#homeCam{color:#bfc4c6}
#quickRig{order:2;background:#232729;color:#dce1e2}
#lensMarks{pointer-events:none;position:absolute;inset:4%;z-index:1;opacity:.58;background:linear-gradient(white,white) left top,linear-gradient(white,white) left top,linear-gradient(white,white) right top,linear-gradient(white,white) right top,linear-gradient(white,white) left bottom,linear-gradient(white,white) left bottom,linear-gradient(white,white) right bottom,linear-gradient(white,white) right bottom;background-repeat:no-repeat;background-size:17px 1px,1px 17px,17px 1px,1px 17px,17px 1px,1px 17px,17px 1px,1px 17px}
.simple #stage{box-shadow:inset 0 0 0 1px #ffffff0f}
.simple #badge{top:6%;left:5.2%;padding:4px 9px;font-size:12px;border-radius:5px;background:#111516b8}
.simple #badge:not(.live):before{background:var(--mint)}
.simple #notice{max-width:88%;width:max-content;font-size:13px;top:12%}
.simple aside{border-radius:13px;padding:0;background:#1b1e1f;display:block;overflow:hidden;contain:size}
#shelf{height:100%;display:flex;min-height:0;flex-direction:column}
#shelf>.row{margin:0;padding:15px 16px;border-bottom:1px solid #323738}
#shelf>.row small{display:inline-block;font-size:13px;margin:0 0 0 4px;color:#b2b9bb}
#newTake{color:var(--mint);background:#21342e;border-color:#335348}
#newTake:hover{background:#294a40}
#noTakes{text-align:center;display:grid;justify-items:center;gap:10px;align-content:center;flex:1;padding:15px}
#noTakes svg{height:42px;width:42px;stroke-width:1.25;color:#7f928d;margin-bottom:6px}
#noTakes small{line-height:1.9;margin:0;font-size:13px}
#noTakes b{font-size:15px;color:#ddd;font-weight:500}
#tiles{overflow:auto;scrollbar-width:thin;min-height:0;max-height:100%}
#tiles:not(:empty){padding:8px 9px;flex:1}
.tile{display:flex;align-items:center;gap:2px;border:1px solid transparent;border-radius:9px;padding:7px;margin:1px 0 5px}
.tile:hover{background:#262a2b}
.tile.selected{background:#20342f;border-color:#45695e}
#tiles .previewTile{padding:0;flex:1;justify-content:flex-start;height:auto;text-align:left;min-width:0;gap:12px;background:none}
.previewTile b{font-size:14px;font-weight:520}
.previewTile img{width:46%;max-width:119px;aspect-ratio:16/9;border-radius:6px;object-fit:cover}
.previewTile small{font-size:12px;white-space:nowrap;color:#adb6b7}
#tiles .removeTile{padding:5px;color:#909899}
#tiles .removeTile:hover{color:#ffbba9}
#basket{padding:12px;border-top:1px solid #343839}
#basket button{width:100%;background:#2d3434;height:39px;color:var(--mint);padding:0 12px}
#basketTime{margin-left:auto;font-size:12px;color:#c9d0cd}
#runner{height:23px;display:flex;align-items:center;margin-top:6px;padding:0 5px}
#seek{appearance:none;padding:0;margin:0;width:100%;height:5px;border-radius:7px;cursor:pointer;background:linear-gradient(90deg,var(--mint) var(--progress),#383d3f var(--progress))}
#seek::-webkit-slider-thumb{appearance:none;width:12px;height:12px;border-radius:50%;background:var(--mint);box-shadow:0 0 0 3px #10141544}
#seek::-moz-range-thumb{background:var(--mint);border:none}
.simple .bar{gap:10px;min-height:48px;padding:4px 0}
.simple .bar button{height:37px;font-size:14px}
.simple #clock{font:13px ui-monospace,monospace}
.simple #back{padding:4px 7px}
.simple #record{background:#ed765d;border:1px solid #f58975;color:#200d08;font-weight:610;padding:0 16px}
.simple #record:hover{background:#ff937d}
.simple #record svg{color:#42160c;fill:#42160c}
.simple #save{background:#273031;color:var(--mint);border:1px solid #385449;font-weight:500}
.simple #save:hover{background:#33453f}
.simple #hint{padding-top:6px;color:#9ba2a4}
#lengthLabel{margin:0 5px 0 0;color:#aab2b4;gap:5px}
#length{width:61px;padding:0 5px 0 10px}
#choices{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:9px}
#choices button{background:#202425;text-align:left;justify-content:flex-start;padding:12px 16px;height:66px;gap:12px;border:1px solid #303536}
#choices button:hover{border-color:#527165;background:#283834}
#choices svg{width:19px;height:19px;color:var(--mint)}
#choices small{display:block;color:#aab3b5;line-height:1.5;margin-top:2px}
.review #view{cursor:default}
#screenLength input{width:65px}
#normalRate{color:var(--mint)}
@media(max-width:1100px){.simple section{gap:13px;grid-template-columns:minmax(0,1fr) 256px}.simple .bar{gap:6px}.simple .bar button{font-size:13px;padding-inline:9px}#choices button{padding:8px;gap:7px}}
@media(max-width:900px){.simple section{display:block}.simple aside{contain:none;margin-top:19px}#tiles:not(:empty){display:grid;grid-template-columns:1fr 1fr;max-height:300px}#noTakes{padding:22px}#noTakes svg{display:none}.brand small{display:none}.simple main{max-width:800px}header nav button{padding:0 9px;font-size:13px}}
@media(max-width:660px){header{height:94px;position:relative;align-items:start;padding-top:9px}header nav{top:43px;left:50%;width:94%;justify-content:center}header nav button{flex:1;padding:0 5px}header nav svg{display:none}.brand{font-size:17px}.brand small{display:block}.simple .top{gap:3px;min-height:56px}.simple .top button{padding:0 6px}#takeName{font-size:14px}#titleBlock{flex-wrap:wrap;gap:5px}#choices small,#homeCam,#kindCaption{display:none}#choices{gap:5px}#choices button{font-size:12px;justify-content:center;height:41px;padding:4px;gap:4px}#choices svg{width:14px}.simple .bar{gap:4px}.simple #clock{font-size:11px}.simple .bar button{font-size:12px;padding-inline:6px}.simple #record{padding-inline:9px}#lengthLabel{margin-right:0}#tiles:not(:empty){grid-template-columns:1fr}#single svg,#quickAdd svg,.simple .bar .push{display:none}.simple #notice{font-size:11px}.simple #hint{font-size:11px}.simple #back{padding:0 2px}.simple .bar{justify-content:space-between}#length{width:48px}}
.simple:not(.review):not(.rolling) #lengthLabel{order:2;border-left:1px solid #404445;padding-left:16px;margin-left:3px}
.simple #save{order:3}
.simple #notice{bottom:auto;white-space:normal}
.simple .top #quickRig{max-width:146px}
#numCuts{margin-left:0}
body.tidy #marks{display:none}
body.mixing #workspace{min-height:0}
@media(min-width:821px){body.mixing main{width:min(96%,max(920px,calc((100dvh - 391px)*1.777 + 428px)),1710px)}}
@media(max-width:660px){
body header,body:not([data-page=edit]) header{height:96px!important}
header nav{z-index:10}#titleBlock{max-width:100%}
.simple .top #quickRig{max-width:121px}
.simple:not(.review):not(.rolling) .bar{display:grid;grid-template-columns:32px 70px 1fr auto;gap:8px}
.simple:not(.review):not(.rolling) #lengthLabel{grid-column:1/4;justify-self:end;order:3;border:none;padding-left:0}
.simple:not(.review):not(.rolling) #save{grid-column:4;order:4}
.simple .bar #clock{font-size:10px}
.simple .bar #play{padding-inline:3px}
.simple .bar #single,.simple .bar #quickAdd{padding-inline:5px}
}

#act,#quickRig{display:none!important}
body.unified .top{gap:7px;position:relative;z-index:6}
body.unified .top button{padding:0 10px}
.onFloor.simple main{width:min(96%,max(990px,calc((100dvh - 278px)*1.78 + 353px)),1720px)}
.onFloor.simple section{grid-template-columns:minmax(0,1fr) clamp(286px,26%,380px);gap:19px}
.onFloor.simple aside{display:flex;flex-direction:column;gap:0;overflow:auto}
.onFloor #shelf{min-height:155px;height:auto;flex:1}
.onFloor #shelf>.row{border-bottom:0;margin:0;padding:13px 16px 5px}
.onFloor #noTakes{background:#171a1b;border:1px dashed #343b3b;margin:11px 14px 15px;border-radius:10px;gap:2px;padding:10px}
.onFloor #noTakes svg{color:#566e68;margin-bottom:10px}
.onFloor #noTakes small{font-size:12px}
.onFloor #shelf:has(.tile) #tiles{min-height:84px}
.onFloor.seated #noTakes svg,.onFloor.seated #noTakes small{display:none}
.onFloor.seated #noTakes{flex:none;height:60px}
#liveSide{flex:none}
.onFloor #liveSide{border-bottom:1px solid #343839}
#stageCast{padding:13px 16px 14px}
#stageCast .row{margin:0}
#propsToggle{color:#b9c2c1;border:1px solid #394340;height:27px}
#players,#propLine{display:flex;gap:6px;flex-wrap:wrap}
#players:not(:empty),#propLine{margin-top:10px}
#players{max-height:96px;overflow:auto}
#players button,#propLine button{background:#2b3032;border-radius:8px;gap:9px;min-width:75px;flex:1;height:37px;border:1px solid transparent;font-size:12px}
#players button.active,#players button:hover{background:#263a35;border-color:#63877f}
#castHint{color:#acb7b5;margin:9px 0 0;line-height:1.7}
#monitorWrap{padding:14px;border-bottom:1px solid #343839;background:#15191a}
#monitorWrap small{margin:0;letter-spacing:.3px}
#led{display:inline-block;width:7px;height:7px;border-radius:50%;background:#8ee3c9;vertical-align:2px;margin-right:4px}
.taking:not(.rehearsal) #led{background:#ff785f;box-shadow:0 0 10px #ff775566}
#through{position:relative;height:auto;display:block;width:100%;padding:0;overflow:hidden;border:1px solid #405453;opacity:1}
#through canvas{width:100%;height:auto;aspect-ratio:16/9}
#through span{position:absolute;display:flex;align-items:center;gap:5px;bottom:6px;right:6px;padding:4px 7px;background:#101617cf;font-size:11px;border-radius:5px}
#through:hover{border-color:var(--mint)}
#through span svg{width:12px;height:12px}
#angles{position:relative}
#angleList{position:absolute;top:41px;right:0;display:grid;grid-template-columns:repeat(2,1fr);gap:5px;background:#222627;border:1px solid #434a4b;border-radius:12px;padding:10px;z-index:8;box-shadow:0 15px 30px #0005}
#angleList button{background:#303738;text-align:center;min-width:80px}
#angleList button:hover{background:#455d56;color:var(--mint)}
#setBar{gap:7px;flex-wrap:wrap}
#setBar button{height:34px;font-size:13px}
#setBar fieldset{padding:0}
#setBar .targetpair,#timerBox{display:flex;align-items:center}
.targetpair{border-radius:8px;background:#232729}
.targetpair:has(.active){background:#263e38}
.targetpair .active,.targetpair button+button{color:var(--mint)}
#setBar .targetpair button+button{padding:0 8px;font-size:17px}
#tripod,#backToSet{background:#95e4cd;color:#10241e;font-weight:600}
#tripod.fixed{background:#2e443e;color:#91e1c9}
#tripod:hover,#backToSet:hover{filter:brightness(1.12)}
#addCast{border:1px solid #3a4243;margin-right:8px}
#timerBox{gap:6px}
#timer{padding:0 8px}
#snap{border:1px solid #485053}
#controls{position:relative}
#controlBand{padding:11px 0 2px;gap:10px;flex-wrap:wrap}
#controlBand button{font-size:13px;height:29px}
#pilotName{font-weight:550;color:#8ee3c9}
#quickPen{color:var(--mint);background:#21332f}
#quickPen.on,#keepAct{color:#24210d;background:var(--gold)}
#returnTop{color:#bac0c2}
#counter,#targetCursor,#pickLabel,#flash{position:absolute;z-index:4;pointer-events:none}
#counter{font:650 85px system-ui;color:white;background:#11171944;text-shadow:0 4px 18px #0008;inset:0;display:grid;place-content:center}
#flash{inset:0;opacity:0;background:white}
#targetCursor,#pickLabel{background:#112521ef;border:1px solid #78c6b1;color:#b3ffe5;padding:5px 10px;border-radius:7px;font-size:13px}
#targetCursor{transform:translate(-50%,-145%)}
#pickLabel{left:50%;transform:translateX(-50%);bottom:12px}
.pointing #view,.pointing #pins button{cursor:crosshair}
.pointing #stage{outline:2px solid #93e3d0}
.onFloor #stage #guide,.onFloor #save,.onFloor #titleBlock{display:none}
.onFloor .bar{min-height:52px}
.onFloor #clock{margin-left:1px}
.onFloor #badge:not(.live):before{background:var(--mint)}
.rehearsal #record{background:#8ee3c9!important;color:#121c18!important;border:0!important}
.rehearsal #record svg{stroke:#123b32;fill:none}
#leaveReview{background:#253930;color:var(--mint)}
#reviewName{margin-left:6px}
.review #choices button{height:65px}
body.unified:not(.onFloor) #targets{display:none}
body.unified:not(.onFloor) #monitorWrap{padding:4px 2px 10px}
body.unified:not(.onFloor) #setBar{width:100%}
@media(max-width:1100px){.onFloor.simple section{grid-template-columns:minmax(0,1fr) 268px;gap:14px}.unified #setBar{gap:4px}body.unified .top button{font-size:12px;padding:0 7px}.onFloor #stageCast{padding:10px 13px}.onFloor #monitorWrap{padding:9px}.onFloor #castHint{font-size:11px}}
@media(max-width:900px){
.onFloor.simple section{display:flex;flex-direction:column}
.onFloor.simple aside{overflow:visible;contain:none}
.onFloor .top{min-height:auto;padding:9px 0}
.onFloor #shelf{max-height:400px}
.onFloor.seated #workspace{position:relative}
.onFloor.seated #monitorWrap{display:none}
#smallScreen{position:absolute;right:9px;bottom:9px;width:min(32%,196px);z-index:3;box-shadow:0 3px 18px #0007;background:#111b1c;border-radius:9px}
#smallScreen #through span{display:none}
#angleList{right:0}
#controlBand{gap:4px}
#controlBand button{padding-inline:6px;font-size:12px}
}
@media(max-width:660px){#setBar{width:100%}#setBar .targetpair button+button{padding:0 4px}.simple.onFloor .bar{display:flex!important;gap:6px;flex-wrap:wrap}.onFloor .bar button{height:32px;padding-inline:6px}#controlBand .push{display:none}body.unified #setBar button{height:30px}.onFloor .top .push{display:flex}#addCast{margin-right:0}.simple .bar #timer{padding:0 4px}.simple .bar #clock{font-size:11px}.onFloor #castHint{font-size:12px}#angles{position:static}#angleList{top:60px;right:5px}#setBar svg{width:14px}.onFloor #badge{font-size:10px}.review #choices button{height:42px}}

@media(min-width:1101px){.onFloor.simple.hasRigs section{grid-template-columns:minmax(0,1fr) clamp(344px,30%,430px)}}
.onFloor.seated #monitorWrap:not([hidden]){display:block}
#monitorGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;max-height:37vh;overflow-y:auto;scrollbar-width:thin}
#monitorGrid.single{grid-template-columns:1fr}
.rigCard{position:relative;border-radius:8px;overflow:hidden;background:#060909;aspect-ratio:16/9;color:white;isolation:isolate}
.rigCard canvas{width:100%;height:100%;cursor:grab}
.rigCard canvas:active{cursor:grabbing}
.rigCard:after{position:absolute;inset:0;content:"";border-radius:inherit;box-shadow:inset 0 0 0 1px #ffffff42;pointer-events:none}
.rigCard.chosen:after{box-shadow:inset 0 0 0 2px #96ebce}
.rigCard button,.rigCard b,.fullClock{position:absolute;top:6px;background:#101719cc;border-radius:6px;display:grid;place-items:center;font:600 12px system-ui;padding:0;min-width:24px;height:24px;color:white}
.rigCard b{left:6px;pointer-events:none}
.rigCard.chosen b{background:#98eacf;color:#152a26}
.rigCard button{right:6px;cursor:pointer}
.rigCard button svg{width:14px;height:14px}
.rigCard .removeRig{right:35px;opacity:0}
.rigCard:hover .removeRig,.rigCard .removeRig:focus-visible{opacity:1}
.rigCard .removeRig:hover{background:#a83230}
.rigCard .expand:hover{background:#244e45}
.rigCard.enlarged{position:fixed;inset:0;width:100vw;height:100dvh;border-radius:0;z-index:10000;display:grid;place-items:center;background:black}
.rigCard.enlarged canvas{width:min(100vw,177.777dvh);height:auto;aspect-ratio:16/9}
.rigCard.enlarged .removeRig,.rigCard:not(.enlarged) .fullClock{display:none}
.rigCard.enlarged button,.rigCard.enlarged b{top:18px;width:42px;height:42px;font-size:20px}
.rigCard.enlarged b{left:18px}
.rigCard.enlarged .expand{right:18px}
.rigCard.enlarged button svg{width:21px;height:21px}
.fullClock{left:66px;top:18px;height:42px;padding:0 12px;pointer-events:none}
.taking:not(.rehearsal) .fullClock{background:#a2332a}
.rackFoot{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;margin-top:9px}
.rackFoot label,.rackFoot small{font-size:11px;color:#a7b7b3}
.rackFoot label{display:flex;gap:4px;align-items:center;cursor:pointer;color:#d0dfda}
#handCheck{margin:0;accent-color:#95e4cd}
#lensOwner,#restoreRack{background:#20352f;color:#93e6ce;opacity:1;font-weight:600}
#lensOwner:disabled{cursor:default}
.hasRigs.onFloor #noTakes small,.hasRigs.onFloor #noTakes svg{display:none}
.hasRigs.onFloor #noTakes{height:56px;flex:none}
.hasRigs.onFloor #shelf:has(.tile){min-height:222px}
@media(hover:none){.rigCard .removeRig{opacity:1}}
@media(max-width:900px){#monitorGrid.single{grid-template-columns:minmax(0,350px)}#monitorGrid{max-height:48vh}#liveSide #monitorWrap{padding:10px}}
#handCheck{width:15px;height:15px;cursor:pointer}
.rackFoot label{gap:6px}

#filters{display:flex;align-items:center;gap:5px;margin:9px 12px 2px;min-width:0;flex-shrink:0}
#filters button{border:1px solid #353e3d;background:#22292a;color:#c8d1d0;height:29px;font-size:12px;flex:none;gap:6px;padding:0 10px;border-radius:8px}
#filters button[aria-pressed=true],.tabs button[aria-pressed=true],#frames .picked{background:#29443d;border-color:#4a8372;color:#a2f2d8}
#filters button:hover,.tabs button:hover{border-color:var(--mint)}
#filters b{font-weight:600}
#filters span{opacity:.68;font-size:11px}
#camList,#frames{display:flex;gap:5px;align-items:center;overflow-x:auto;scrollbar-width:thin;scrollbar-color:#486459 transparent}
#camList{padding:2px 0}
#tiles .adjusted{color:#94dec7}
#tune,#pinView.ready{background:#95e4cd;color:#122c24;font-weight:600}
#tune:hover,#pinView.ready:hover{background:#b5fce4}
#tunePanel{height:100%;padding:18px 15px;overflow:auto;scrollbar-width:thin;display:flex;flex-direction:column;gap:16px}
#tunePanel>*{flex:none}
.panelHeading,.motionTitle,.panelFoot,.lensRow,#frameTools{display:flex;align-items:center;gap:8px;justify-content:space-between}
.panelHeading span{padding:4px 8px;background:#2b3735;color:var(--mint);font-size:12px;border-radius:6px}
#tunePanel p{font-size:13px;line-height:1.7;margin:0;color:#c1ccca}
#tunePanel .scopeText{font-size:12px;color:#99aaa7}
.lensRow{padding-bottom:15px;border-bottom:1px solid #323a39}
#focal,#lensHeight,#corner{min-width:50px;width:0;flex:1;padding:0;margin:0;accent-color:var(--mint);height:19px;cursor:pointer}
#mm,#lensMeters,#roundValue,#atTime{font-size:12px;letter-spacing:0;font-variant-numeric:tabular-nums;color:#bde7db}
#mm,#lensMeters,#roundValue{min-width:61px;text-align:right}

#pinView{background:#29443d;color:#aeefd9}
#frames{flex-wrap:wrap;max-height:128px;overflow:auto}
#frameSec{width:69px;height:30px;padding:2px 4px;font-size:12px}
#delFrame{color:#ffb6a2}
.panelFoot{margin-top:auto;padding-top:14px;border-top:1px solid #323a39}
#tunePanel button{white-space:nowrap}
.tuning #view{cursor:grab}.tuning #view:active{cursor:grabbing}
.tuning #seeRaw{user-select:none;touch-action:none;background:#233a34;color:var(--mint)}
.tuning #seeRaw:active{background:var(--mint);color:#102720}
.tuning #runner:has(:disabled){opacity:.45}
@media(min-width:901px){.tuning.simple section{grid-template-columns:minmax(0,1fr) clamp(295px,26%,340px)}}
@media(max-width:900px){.tuning #tunePanel{height:auto;gap:11px}.tuning .panelFoot{margin-top:0}.tuning #hint{display:none}#frames{max-height:99px}}
@media(max-width:660px){.tuning .bar{flex-wrap:wrap}.tuning .bar button{height:32px}.simple.review .bar{flex-wrap:wrap}#reviewName{font-size:13px}.simple.review .top{flex-wrap:wrap;padding-block:7px}.review #tune{font-size:12px}#tunePanel{padding:13px}#tunePanel p{font-size:12px}.tuning .bar #seeRaw{margin-left:auto}.tuning #keepTune svg{display:none}.tuning .bar #clock{font-size:10px}}
#tiles .previewTile img{width:39%;max-width:105px}
#tiles .previewTile{gap:9px}
#tiles .previewTile span{min-width:0}
#tiles .previewTile b{display:block;font-size:13px;line-height:1.4;white-space:normal;overflow-wrap:anywhere}
#tiles .previewTile small{font-size:11px}
#tiles .removeTile{flex:none}
.review #newTake{display:none}
#filters #expandCams{font-size:16px;padding:0 5px;width:24px}
#filters.allOptions{align-items:flex-start}
#filters.allOptions #camList{max-height:134px;flex-wrap:wrap;overflow:auto;padding:0 1px}
#filters #camList{flex:1}
#filters.allOptions #camList button{padding:0 8px}

.hasRigs #noTakes b{display:none}
.tuning #runner{display:none}
.tuning #stage{border-radius:11px}
.tuning .top{min-height:52px}
#tunePanel{gap:14px;padding:17px;scrollbar-width:thin}
.miniStage{position:relative}
#lensMap{width:100%;aspect-ratio:1.52;cursor:move;border-radius:9px;touch-action:none}
.miniStage span{position:absolute;bottom:6px;left:6px;padding:4px 6px;background:#0e1819ad;color:#f8e4b2;font-size:11px;border-radius:4px;pointer-events:none}
#tuneMore{font-size:13px;color:#b9c6c4}
#tuneMore summary{cursor:pointer;padding:4px 0}
#tuneMore div{display:grid;gap:6px;margin-top:8px}
#tuneMore button{background:#262c2d;justify-content:flex-start}
#tuneMore button:hover{background:#304b44}
.panelFoot small{margin:0;color:#a8b4b0;font-size:12px}
#tuneTrack{margin:10px 0 5px;background:#191e20;border-radius:10px;border:1px solid #30393a;padding:10px 14px 12px;user-select:none}
#pointActions{display:flex;align-items:center;gap:8px;min-height:32px}
#pointActions button{height:31px;font-size:13px;border-radius:7px;white-space:nowrap}
#meaning{font-size:13px;color:#c6d4d0;margin-right:auto;line-height:1.55}
#pinView{display:flex;gap:7px;color:#a9f3da;border:1px solid #3f675d;background:#243e37}
#pinView:hover,#pinView.ready{background:#9ce9d1;color:#162721}
#pinView svg{width:16px;height:16px}
#frameLine{position:relative;padding:14px 6px 20px;cursor:pointer;touch-action:none;outline-color:#80d7bf}
#ribbon{height:19px;border-radius:4px;position:relative;background:linear-gradient(90deg,#325d53,#3d7062);box-shadow:0 0 0 1px #4a85744d inset}
#ribbon.moving{background:repeating-linear-gradient(115deg,#364044 0 4px,#414e52 4px 6px)}
#spanPath{display:none;position:absolute;top:8px;border-top:3px solid #99eed5}
.linked #spanPath{display:block}.pending #spanPath{border-top:2px dashed #ffda90}
#timeHead{position:absolute;width:2px;top:-6px;bottom:-5px;background:#ffefce;pointer-events:none;transform:translateX(-1px)}
#timeHead:before{position:absolute;content:'';top:-1px;left:-4px;width:10px;height:7px;background:#ffefce;clip-path:polygon(0 0,100% 0,100% 55%,50% 100%,0 55%)}
#pointLayer button,#trialPoint{position:absolute;height:28px;top:50%;width:19px;padding:0;display:grid;place-items:center;background:transparent;transform:translate(-50%,-50%);z-index:2;cursor:ew-resize;touch-action:none}
#pointLayer button:after,#trialPoint:after{content:'';width:12px;height:12px;background:#a2f4d9;border:2px solid #142521;transform:rotate(45deg);border-radius:2px}
#pointLayer button.picked{z-index:3}
#pointLayer button.picked:after{background:#ffda8a;box-shadow:0 0 0 2px #fff0cd88}
#pointLayer button:hover:after{background:white}
#pointLayer button.replacing{visibility:hidden}
#trialPoint{z-index:4;pointer-events:none}
#trialPoint:after{border:2px solid #ffdc94;background:#202a2a;box-shadow:0 0 0 2px #161c18}
#timeTicks{position:relative;margin:0 6px;font-size:11px;line-height:1;color:#9eaead;pointer-events:none;font-variant-numeric:tabular-nums}
#timeTicks span{position:absolute;top:8px;transform:translateX(-50%)}
#timeTicks span:first-child{transform:none}#timeTicks span:last-child{transform:translateX(-100%)}
#frameLine.locked{cursor:default}
#frameTools{padding-bottom:12px;border-bottom:1px solid #333b39}
#delFrame{background:#3a2b28;height:29px}
.tuning #clock{font-size:12px;font-variant-numeric:tabular-nums}
@media(max-width:900px){#lensMap{max-height:194px}.tuning #tunePanel{display:grid;grid-template-columns:1fr 1fr;align-items:center}.miniStage{grid-column:1;grid-row:1/6}.tuning .panelHeading,.tuning .lensRow,.tuning #frameTools,.tuning .panelFoot,.tuning #tuneMore{grid-column:2}.tuning #frameTools{flex-wrap:wrap}}
@media(max-width:660px){#pointActions{flex-wrap:wrap}#meaning{font-size:12px}#tuneTrack{padding:9px}#pointActions button{font-size:12px;height:29px}#pinView{margin-left:auto}.tuning #clock{font-size:10px}.tuning .bar #seeRaw{margin-left:0}.tuning .bar #play{padding-inline:6px}.tuning .bar button{font-size:11px}.tuning #tunePanel{display:flex}#lensMap{aspect-ratio:1.8}.miniStage{order:2}#tunePanel .panelFoot{order:3}.tuning .lensRow{padding-bottom:6px}}
#pointActions #frameTools{padding:0;border:0;display:flex;gap:9px;white-space:nowrap}
#pointActions #frameTools label{display:flex;gap:4px;align-items:center;color:#d3c29c;font-size:12px}
#pointActions #frameSec{width:67px;font-variant-numeric:tabular-nums;color:#ffe2a4;border-color:#575043}
#pointActions #delFrame{font-size:12px;padding:0 9px}
@media(max-width:660px){#pointActions #frameTools{margin-left:auto}#meaning{font-size:11px}.tuning #tunePanel{align-items:stretch}.tuning #pointActions{gap:4px}}
#tunePanel{gap:12px;padding:14px}
#tuneTargets{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
#tuneTargets>div{display:flex;background:#272d2f;border-radius:7px;align-items:center}
#tuneTargets button{flex:1;min-width:0;padding:0 4px;gap:4px;font-size:12px;background:none}
#tuneTargets button+button{flex:0 0 22px;height:25px;font-size:17px;color:#a1d4c4}
#tuneTargets button svg{width:13px;height:13px;flex:none}
#tuneTargets button.bound{color:var(--mint)}
#tuneTargets button:hover,#tuneTargets button[aria-pressed=true]{color:#c1fbe4;background:#305045}
.lensPicking #view,.lensPicking #lensMap{cursor:crosshair}
.lensPicking #stage{outline:2px solid #7ce2c5}
#cornerTools{display:flex;flex-direction:column;gap:5px}
#tunePanel #cornerTools .lensRow{padding-bottom:0;border:none}
#cornerTools:has(:disabled){opacity:.58}
#cornerTools .roundRow{display:flex;justify-content:space-between;margin:0 67px 0 36px}
#cornerTools button{height:21px;font-size:11px;color:#bfeadf;background:#2e4b43;padding:0 6px}
#cornerTools button:hover:enabled{background:#396257}
#cornerTools:has(:disabled) .roundRow{visibility:hidden}
#tunePanel .lensRow:has(#lensHeight){padding-bottom:0;border:none}
#tunePanel .lensRow{padding-bottom:11px}
#tunePanel .panelFoot{padding-top:8px}
#largeMap{position:absolute;top:7px;right:7px;background:#0d1c1bd6;color:#dbf4eb;padding:0;width:28px;height:28px}
#largeMap svg{width:15px;height:15px}
#tunePanel.mapLarge .miniStage{position:fixed;inset:50% auto auto 50%;transform:translate(-50%,-50%);width:min(90vw,114dvh,980px);z-index:1000;box-shadow:0 0 0 100vmax #091011bd;border-radius:13px;overflow:hidden}
#tunePanel.mapLarge #lensMap{max-height:none;aspect-ratio:1.45}
#tunePanel.mapLarge #largeMap{width:42px;height:42px}
#tunePanel.mapLarge .miniStage span{bottom:12px;left:12px;font-size:14px}
@media(max-width:900px) and (min-width:661px){#tunePanel #tuneTargets,#tunePanel #cornerTools{grid-column:2}.tuning .miniStage{grid-row:1/8}}
#pointLayer button.mapFocus:after{box-shadow:0 0 0 3px #a6f8de90}
#tunePanel .miniStage #mapHelp{pointer-events:none}
#mapTime{position:absolute;top:-3px;bottom:-3px;width:0;border-left:2px dashed #ffda88;pointer-events:none;z-index:5}
#mapTime:before{content:"";position:absolute;left:-6px;top:8px;width:8px;height:8px;background:#162b2c;border:1px solid #ffda88;transform:rotate(45deg)}

#tunePanel .lensRow:has(#focal){padding-bottom:0;border-bottom:none}
#lensHeight:focus-visible{outline:2px solid var(--mint);outline-offset:3px}

.frameLayer{position:absolute;inset:0;z-index:3;pointer-events:none;--fx:50%;--fy:50%;--gr:rgba(255,255,255,.64)}
.rigCard.enlarged .frameLayer{inset:50% auto auto 50%;width:min(100vw,177.777dvh);aspect-ratio:16/9;transform:translate(-50%,-50%)}
.frameLayer button.frameHandle{display:grid;place-items:center;position:absolute;top:var(--fy);left:var(--fx);right:auto;transform:translate(-50%,-50%);width:36px;height:36px;padding:0;min-width:0;border-radius:50%;color:#ffedab;border:0;background:transparent;cursor:grab;pointer-events:auto;touch-action:none;box-shadow:none}
.frameLayer button.frameHandle svg{width:32px;height:32px;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;fill:none;filter:drop-shadow(0 1px 1px #04100f) drop-shadow(0 0 1px #04100f)}
.frameLayer button.frameHandle:hover,.frameLayer.dragging .frameHandle{color:#a1ffe8;background:#10282236}
.frameLayer.dragging .frameHandle{cursor:grabbing}
.frameLayer:not(.dragging) :is(.frameGuides,output){display:none}
.frameGuides{position:absolute;inset:0;background:linear-gradient(to right,var(--gr) 1px,transparent 1px) 0 0/33.333333% 100%,linear-gradient(to bottom,var(--gr) 1px,transparent 1px) 0 0/100% 33.333333%;box-shadow:inset 0 0 0 1px var(--gr)}
.frameLayer output{position:absolute;left:50%;bottom:9px;transform:translateX(-50%);border-radius:6px;background:#0c171ce8;color:#ffedab;padding:5px 10px;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.rigCard:not(.enlarged) .frameLayer .frameHandle{width:24px;height:24px}
.rigCard:not(.enlarged) .frameLayer .frameHandle svg{width:21px;height:21px}
.rigCard:not(.enlarged) .frameLayer output{bottom:4px;font-size:10px;padding:2px 6px}
.rigCard>.expand,.rigCard>.removeRig{z-index:4}
</style></head>
<body>
<header><b class="brand"><i data-i="Clapperboard"></i>栎庭 <small>运镜片场</small></b>
<nav><button id="film"><i data-i="Video"></i>片场</button><button id="act" hidden><i data-i="Users"></i>操作人物</button><button id="edit"><i data-i="Scissors"></i>组合剪辑<span id="numCuts" hidden></span></button></nav>
<button id="returnEditor"><i data-i="ArrowLeft"></i>返回编辑器</button></header>
<main>
<div class="line top">
<div id="setBar" class="line" hidden>
<button id="tripod" class="mount"><i data-i="Pin"></i>架好相机</button>
<button hidden id="restoreRack">恢复联拍</button><button id="backToSet" hidden>回到片场</button>
<button id="addCast"><i data-i="UserRoundPlus"></i>加人物</button>
<button id="lensOwner" title="切回手持构图"></button><div class="targetpair"><button id="pointFollow"><i data-i="Crosshair"></i>跟随</button><button id="unFollow" title="解除跟随" hidden>×</button></div>
<div class="targetpair"><button id="pointLook"><i data-i="ScanEye"></i>看向</button><button id="unLook" title="解除看向" hidden>×</button></div>
<div id="angles">
<button id="angleBtn"><i data-i="Aperture"></i>构图</button>
<div id="angleList" hidden></div></div>
</div>
<button id="leaveReview" hidden><i data-i="ArrowLeft"></i>回片场</button>
<strong id="reviewName" hidden></strong>
<button id="tune" hidden><i data-i="Aperture"></i>调整这条</button>
<div id="setTools" class="line">
<button id="overview" hidden>回到全场</button><div id="eyes" class="modes"><button data-eye="top">俯视</button><button data-eye="chase">第三人称</button><button data-eye="first">第一人称</button></div></div>
<div id="titleBlock" class="line" hidden><span id="kindCaption"></span><strong id="takeName"></strong><button id="homeCam" title="回到场地全景"><i data-i="ScanFace"></i>复位</button><select id="quickRig" aria-label="取景角度"><option value="">自由取景</option><option value="wide">场地全景</option><option value="sky">俯拍</option><option value="orbit">环绕</option><option value="side">侧面</option><option value="front">正面</option><option value="back">背后</option><option value="shoulder">过肩</option><option value="first">第一人称</option></select></div><div id="methods" class="line" hidden><strong>摄影机</strong></div>
<small id="combo" hidden></small><div id="editing" class="line" hidden><strong id="clipName"></strong><small id="scope"></small></div>
<div class="push"></div><div id="takes" class="line" hidden><button id="takeover">接管</button><button id="pickRange">选段重录</button></div><button id="details" hidden><i data-i="Route"></i>拍摄工具</button><button id="undo" title="撤销"><i data-i="Undo2"></i>撤销</button><button id="clay"><i data-i="Box"></i>白模</button><button id="export" class="border" hidden><i data-i="Download"></i>导出</button></div>
<section>
<div id="workspace">
<div id="tools" class="line" hidden>
<strong id="active"></strong><button id="pen"><i data-i="Route"></i><span>画路径</span></button>
<select id="reuse" aria-label="复制路径"></select><button id="reverse">反向</button><button id="clearPath">清空路径</button>
<div class="push"></div><button id="revert" hidden>恢复</button><button id="stamp" class="gold">记录位置</button>
</div><div id="stage"><div id="lensMarks" hidden></div><canvas id="view"></canvas><canvas id="paths"></canvas><div id="pins"></div>
<div id="counter" hidden></div><div id="targetCursor" hidden></div>
<div id="pickLabel" hidden></div><div id="flash"></div><div id="badge">正在布置场地</div><div id="meters" hidden></div><div id="notice" role="status" hidden></div>
<div id="guide" hidden><b>从空片场开始</b><span>添加人物或选择道具，画出第一条路径</span></div>
<div id="navigator" hidden><div class="line"><span id="mapName"></span><button id="expand" title="放大地图"><i data-i="Maximize2"></i></button><button id="collapse" title="收起地图"><i data-i="Minus"></i></button></div><canvas id="map"></canvas></div><button id="reopen" hidden><i data-i="Map"></i>地图</button>
<button id="cancelPick" hidden>取消选择</button></div>
<div id="controlBand" class="line" hidden>
<b id="pilotName"></b><div id="eyeSlot"></div>
<button id="waveNow" hidden>挥手</button>
<div class="push"></div><button id="quickPen"><i data-i="Route"></i>画路径</button>
<button id="returnTop" title="取消选中，回到全场">回到全场</button></div>
<div id="tuneTrack" hidden>
 <div id="pointActions">
  <span id="meaning"></span>
 <div id="frameTools" hidden><label><input id="frameSec" type="number" min="0" step=".01" aria-label="构图点时间"> 秒</label><button id="delFrame">删除此点</button></div>
  <button id="dropView" hidden>放弃调整</button>
  <button id="endOffset" hidden>完成整体调整</button>
  <button id="pinView"><i data-i="DiamondPlus"></i><span id="pinText"></span></button>
 </div>
 <div id="frameLine" tabindex="0" role="group" aria-label="点击时间轴定位，拖动菱形修改时间">
  <div id="ribbon"><div id="spanPath"></div><div id="pointLayer"></div><div id="trialPoint" hidden></div><div id="mapTime" hidden></div><div id="timeHead"></div></div>
  <div id="timeTicks"></div>
 </div>
</div>
<div id="runner" hidden><input id="seek" aria-label="定位素材时间" type="range" step=".001" value="0"></div>
<div class="line bar"><button id="abort" hidden>放弃本次</button><button id="back" title="回到开头"><i data-i="SkipBack"></i></button><button id="play" class="light">预演</button><span id="clock"></span><div class="push"></div>
<label id="lengthLabel" hidden>时长<input aria-label="素材时长（秒）" id="length" type="number" min=".1" step=".1">秒</label>
<button id="seeRaw" hidden>按住看原片</button>
<button id="cancelTune" hidden>取消</button>
<button id="keepTune" class="gold" hidden><i data-i="Check"></i>保存这条</button>
<button id="quickAdd" class="border" hidden><i data-i="Plus"></i>加入成片</button>
<button id="single" class="gold" hidden><i data-i="Download"></i>单独导出</button>
<button id="discardRun" hidden>回到起点</button><button id="keepAct" hidden>保留走位</button>
<div id="timerBox" hidden><button id="timer" title="倒计时 3 秒开拍"><i data-i="Timer"></i></button><button id="snap"><i data-i="Camera"></i>拍照</button></div>
<button id="backDub" hidden>选段起点</button><button id="cancel" hidden>放弃</button><button id="finishCuts" class="gold" hidden>完成切镜</button><button id="record" hidden></button><button id="save" class="gold" hidden></button></div>
<div id="choices" hidden>
<button id="angle"><i data-i="Move3d"></i><span>换角度重拍<small>保留表演，重新取景</small></span></button>
<button id="continue"><i data-i="Video"></i><span>接着拍<small>从最后一帧开始</small></span></button>
<button id="again"><i data-i="Plus"></i><span>重新走位<small>保留人物，清除动作</small></span></button>
</div>
<div id="liveStrip" hidden></div><div id="hint"></div>
<div id="timing" class="line" hidden>
<label>开始<input type="number" min="0" step=".1" id="startAt"></label>
<label>时长<input type="number" min=".1" step=".1" id="spanSec">秒</label>
<div class="push"></div>
<button id="earlierKey" title="上一个点">‹</button>
<label id="keyLabel">点位<input type="number" min="0" step=".1" id="pointTime" aria-label="关键帧时间">秒</label>
<button id="laterKey" title="下一个点">›</button>
<label id="altLabel">离地<input id="altitude" type="number" min="0" step=".1">米</label>
</div>
<div id="scrub"><div id="tracks"></div><div id="marks"></div><div id="region" hidden><span data-bound="a"></span><span data-bound="b"></span><b data-bound="slide" title="拖动平移选段">↔</b></div><div id="needle"></div></div>
<div class="line" id="scale"></div>
<div class="line" id="keyTools" hidden><button id="key"><i data-i="DiamondPlus"></i>记录构图</button><button id="unkey">删除此点</button><button id="smooth">平滑路径</button><button id="raw">还原手拍</button><small id="keyInfo"></small></div>
</div>
<aside><div id="tunePanel" hidden>
 <div class="panelHeading"><strong id="sourceKind"></strong><span id="tuneTag"></span></div>
 <div class="miniStage"><canvas id="lensMap" aria-label="悬停黄线查看时间，点线加点，按住拖动，拖动绿点调整位置，拖动白环调整圆度，拖动黄色摄影机调整当前机位"></canvas><span id="mapHelp">拖动机位</span><button id="largeMap" aria-label="放大小地图" title="放大小地图"><i data-i="Maximize2"></i></button></div> <div id="tuneTargets">
  <div><button id="lensPickFollow" title="点选整条素材的跟随目标"></button><button id="lensClearFollow" title="解除跟随" aria-label="解除跟随">×</button></div>
  <div><button id="lensPickLook" title="点选整条素材的看向目标"></button><button id="lensClearLook" title="解除看向" aria-label="解除看向">×</button></div>
 </div>
 <div class="lensRow"><label for="focal">焦距</label><input id="focal" type="range" min="8" max="150" step=".1"><output id="mm"></output></div>
 <div class="lensRow"><label for="lensHeight">高度</label><input id="lensHeight" type="range" min="1" max="190" step="1" title="相机离地高度"><output id="lensMeters" for="lensHeight"></output></div>
 <div id="cornerTools" hidden>
  <div class="lensRow"><label for="corner">圆角</label><input id="corner" type="range" min="0" max="100" step="1" aria-label="贝塞尔圆角"><output for="corner" id="roundValue"></output></div>
  <div class="roundRow"><button id="cornerZero" title="圆角 0%">尖角</button><button id="cornerMax" title="圆角 100%">圆滑</button></div>
 </div>
 <details id="tuneMore"><summary>更多操作</summary><div>
  <button id="offsetAll">整体移动运镜</button>
  <button id="holdView">固定为当前视角</button>
  <button id="resetTune">恢复原片</button>
 </div></details>
 <div class="panelFoot"><button id="undoTune"><i data-i="Undo2"></i>撤销</button><small>仅修改这条素材</small></div>
</div>

<div id="liveSide" hidden>
<div id="monitorWrap" hidden>
<div class="row"><strong><span id="led"></span> <span id="rackTitle"></span></strong><small id="liveTime"></small></div>
<div id="monitorGrid"></div>
<div class="rackFoot"><small>拖动转向 · 滚轮变焦 · 右键平移升降</small><label id="includeHand"><input type="checkbox" id="handCheck">同录手持</label></div>
</div>
<div id="stageCast"><div class="row"><strong>场内人物</strong><button id="propsToggle">道具</button></div>
<div id="players"></div><div id="propLine" hidden><button id="giftPilot">礼盒</button><button id="plantPilot">盆栽</button></div>
<small id="castHint"></small></div>
</div><div id="shelf" hidden>
<div class="row"><strong>素材库 <small id="number"></small></strong><button id="newTake" class="border"><i data-i="Plus"></i>重新走位</button></div>
<div id="filters" role="group" aria-label="按机位筛选" hidden><button id="allCams">全部</button><div id="camList"></div><button id="expandCams" title="展开机位" aria-label="展开机位" hidden>⌄</button></div>
<div id="tiles"></div>
<div id="noTakes"><i data-i="Clapperboard"></i><b>还没有素材</b><small>直接拍摄，或架好相机后<br>走进画面里表演。</small></div>
<div id="basket" hidden><button id="visitEdit"><i data-i="Scissors"></i>组合剪辑<span id="basketTime"></span></button></div>
</div>
<div id="punch" hidden>
<div class="row"><strong id="dubTitle"></strong><button id="dropDub">放弃</button></div>
<div id="dubOwner"></div>
<div id="selectBox">
<p>在下方时间轴拖出需要替换的一段，也可以拖动两端调整。</p>
<div class="line ranges"><label>从<input id="patchIn" type="number" step=".01" min="0" aria-label="局部起点"></label><label>到<input id="patchOut" type="number" step=".01" min="0" aria-label="局部终点"></label></div>
<button id="beginPart" class="gold wide">开始局部重录</button>
<div class="line stretch"><button id="redraw">重新画线</button><button id="cutAcross">直接连接</button></div>
<label>调整为<input id="rateSec" type="number" min=".1" step=".1">秒<button id="speedOnly">仅改速度</button></label>
</div>
<div id="controlBox">
<div id="elapsedDub"></div>
<div class="line legend"><span>原路径</span><span>本次接管</span></div>
<p id="helpDub"></p>
<div class="line stretch" id="toolsDub"><button id="drawDub">画路径</button><button id="waveDub">挥手</button><button id="faceDub">看对方</button></div>
<button id="joinEnd" class="gold wide"></button>
<button id="joinPick" class="wide"></button>
<button id="finishTail" class="wide">从接管处重录到此为止</button>
</div>
<div id="reviewBox">
<div class="line modes" id="compare"><button id="oldDub">原版</button><button id="newDub">新版</button></div>
<div id="durations"></div>
<p id="changeText"></p>
<button id="againDub" class="wide">重新录这段</button>
<label id="syncSaved"><input type="checkbox" id="writeSaved">同时更新已存镜头</label>
<button id="keepDub" class="gold wide">确认替换</button>
</div>
<div id="policy">
<strong>时间处理</strong>
<button id="keepTime" class="policy"><b>保持原时长</b><small>只替换选段，后面的时间不变</small></button>
<button id="realTime" class="policy"><b>保持实际速度</b><small>保留实录节奏，后续沿用原路线</small></button>
</div>
<small id="impact"></small>
</div>
<div id="actors">
<div class="row"><strong>人物</strong><button id="person" class="gold"><i data-i="UserRoundPlus"></i>添加人物</button></div>
<div id="cast"></div><div class="empty" id="none">点「添加人物」，再点地面放下。<br>拖动人物换起点，点「画路径」规划走位。</div>
<div id="roleTools" hidden><div class="line"><button id="wave">挥手</button><button id="face">看对方</button><button id="removeActor"><i data-i="Trash2"></i>删除</button></div></div>
<div class="group"><div class="row"><strong>道具</strong><small>点击道具编辑路径</small></div>
<label><button id="selectGift"><i data-i="Gift"></i>礼盒</button><select id="holder" aria-label="礼盒位置"></select></label>
<div class="line"><button id="plantBtn">盆栽</button><small id="propHint">礼盒也可交给演员携带。</small></div></div>
<div class="group"><label>片场时长<input id="duration" type="number" min=".1" step=".5" aria-label="表演时长（秒）">秒</label><small>自动容纳全部路径和镜头，录制可延长。</small></div>
</div>
<div id="camera" hidden>
<div class="row"><strong id="methodName">自由拍</strong><button id="reset">重置取景</button></div>
<div id="targets">
<label>跟随<select id="follow" aria-label="跟随移动"></select><button id="pickFollow" title="在画面点选跟随对象"><i data-i="Crosshair"></i></button></label>
<label>看向<select id="look" aria-label="镜头看向"></select><button id="pickLook" title="在画面点选看向对象"><i data-i="Crosshair"></i></button></label>
</div>
<div id="presets"><button data-shot="first">第一人称</button><button data-shot="back">背后</button><button data-shot="shoulder">过肩</button><button data-shot="front">正面</button><button data-shot="side">侧面</button><button data-shot="orbit">环绕</button><button data-shot="sky">俯拍</button></div>
<label id="fitLabel"><input id="fit" type="checkbox">时长跟随目标</label><small id="targetHint">跟随决定位置，看向决定朝向。</small>
</div>
<div id="desk" hidden>
<div class="row"><strong>导演监视器</strong><small id="syncTime"></small><button id="fold" title="切换列表和监视器">列表</button></div>
<div class="line" id="actions"><div class="modes" id="intent"><button id="selectRange">选段</button><button id="swapView">替换</button></div>
<button id="startCuts"><i data-i="Circle"></i>开始切镜</button></div>
<div id="instruction"></div>
<div id="monitors"></div>
<div class="row" id="pages"><button id="earlier">上一组</button><small id="pageNum"></small><button id="later">下一组</button></div>
</div>
<div id="trim" hidden>
<div class="row"><strong id="trimTitle">选取素材</strong><button id="all">整段</button></div>
<div class="line ranges"><label>入点<input type="number" id="tin" step=".1" min="0"></label><label>出点<input type="number" id="tout" step=".1" min="0"></label></div>
<div class="line"><button id="inHere">当前为入点</button><button id="outHere">当前为出点</button></div>
<label id="screenLength" hidden>成片中播放<input type="number" step=".1" min=".1" id="clipSeconds" aria-label="片段播放时长">秒<button id="normalRate">原速</button></label>
<div id="moveClip" class="line"><button id="left">前移</button><button id="right">后移</button><button id="copy">复制</button><button id="del">删除</button></div>
<div id="join" class="line"><select id="position" aria-label="插入位置"></select><button id="insert" class="gold">加入成片</button></div>
</div>
<button id="resume" class="border" hidden>恢复上次取景</button><div id="library" hidden><div class="row"><strong id="libTitle">已存镜头</strong><button id="fresh"><i data-i="Plus"></i>新镜头</button></div><div id="shots"></div><div id="noShots" class="empty">满意时点「保存镜头」<br>同一段表演可以换角度再拍</div></div>
</aside></section>
<div id="assembly" hidden><div class="row"><div class="line"><strong>成片</strong><small id="sequence"></small><small id="elapsed"></small></div><div class="line"><button id="split"><i data-i="Scissors"></i>此处分割</button><button id="moviePlay" class="gold"><i data-i="Play"></i>播放成片</button></div></div><div id="reel"></div><small id="rollHint" hidden>拖动分界线调整切镜时间 · 拖动片段调整顺序</small></div>
</main>
<dialog id="ask"><b id="question"></b><p id="info"></p><div class="line"><div class="push"></div><button id="no">取消</button><button id="yes" class="gold">确认</button></div></dialog>
<dialog id="progress">正在导出，请保持页面可见<progress></progress><button id="stop">取消</button></dialog>
</body></html>
`
