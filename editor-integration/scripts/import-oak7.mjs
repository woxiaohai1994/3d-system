// Usage: node scripts/import-oak7.mjs path/to/Oak7-Walk.html
// Parse data only. Never execute scripts from the supplied page.
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {NodeIO,Logger} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import {meshopt} from '@gltf-transform/functions'
import {MeshoptEncoder} from 'meshoptimizer'
const source=readFileSync(process.argv[2])
const html=source.toString('utf8')
const line=html.split(/\r?\n/).find(s=>s.startsWith('const $=')&&s.includes('cfg={'))
const cfg=JSON.parse(line.slice(line.indexOf('cfg=')+4,line.lastIndexOf('}')+1))
if(cfg.n!==3043266||cfg.ni!==6805374||cfg.parts.length!==141) throw Error('Expected Oak7-Walk v7 geometry')
const binary=gunzipSync(Buffer.from(html.match(/<script id="asset" [^>]*>([^<]+)</)[1],'base64'),{maxOutputLength:100000000})
const indexBase=cfg.n*20,starBase=indexBase+cfg.ni*4
const round=x=>Math.round(x*10000)/10000
// Oak is Z-up, Pascal is Y-up. A proper rotation keeps winding and metre scale.
const axes=([x,y,z])=>[x-8,z,-y-4.35].map(round)
const out=fileURLToPath(new URL('../apps/editor/public/backlot/oak7/',import.meta.url))
mkdirSync(out,{recursive:true})
const assets={}
function model(key,name,groups,room){
 const map=new Map(),vertices=[],buckets=new Map()
 const min=[Infinity,Infinity,Infinity],max=min.map(v=>-v)
 function vertex(id){
  if(map.has(id))return map.get(id)
  if (id>=cfg.n)throw Error('Invalid index')
  const p=axes(cfg.lo.map((v,i)=>v+binary.readUInt16LE(id*20+2*i)*cfg.scale[i]/65535))
  p.forEach((v,i)=>{min[i]=Math.min(min[i],v);max[i]=Math.max(max[i],v)})
  map.set(id,vertices.length);vertices.push({p,id});return vertices.length-1
 }
 for(const g of groups){
  const [tags,start,count]=cfg.parts[g]
  for(let k=start;k<start+count;k+=3){
   const i=indexBase+k*4,id=binary.readUInt32LE(i),m=binary[id*20+15]
   if(room!==undefined) {
     // The three disconnected apartment sets have 15 cm party walls. Sort
     // triangles by their centroid rather than cutting furniture meshes.
     const depth=[0,4,8].reduce((sum,k)=>sum-cfg.lo[1]-binary.readUInt16LE(binary.readUInt32LE(i+k)*20+2)*cfg.scale[1]/65535,0)/3
     if(room==='yard' ? depth-4.35<6 :
        room==='trim' ? depth-4.35>=6 :
        room==='block' ? depth-4.35<18&&depth-4.35>-14 :
        Math.floor((depth+.075)/3.15)!==room)continue
   }
   const kind=tags.includes('Glass')?'glass':(m>>4)>7?'metal':(m&15)<5?'satin':'matte'
   if(!buckets.has(kind))buckets.set(kind,[])
   buckets.get(kind).push(vertex(id),vertex(binary.readUInt32LE(i+4)),vertex(binary.readUInt32LE(i+8)))
  }
 }
 const center=min.map((v,i)=>i===1?v:round((v+max[i])/2)),n=vertices.length
 const json={asset:{version:'2.0',generator:'Oak7 to Pascal'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:key,mesh:0}],meshes:[{primitives:[]}],accessors:[],bufferViews:[],buffers:[],materials:[]}
 const chunks=[]
 let length=0
 function data(view,type,count,componentType,extra={}){
  const bytes=Buffer.from(view.buffer)
  const bufferView=json.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.length})-1
  const padding=(4-bytes.length%4)%4
  chunks.push(bytes,Buffer.alloc(padding));length+=bytes.length+padding
  return json.accessors.push({bufferView,componentType,count,type,...extra})-1
 }
 const pos=new Float32Array(n*3),normal=new Float32Array(n*3),colors=new Uint8Array(n*4)
 vertices.forEach(({p,id},i)=>{
   const at=id*20
   const a=binary.readInt8(at+6),b=binary.readInt8(at+7),d=binary.readInt8(at+8)
   const mag=Math.hypot(a,b,d)
   normal.set(mag?[a/mag,d/mag,-b/mag]:[0,1,0],i*3)
   for(let j=0;j<3;j++){
    pos[3*i+j]=p[j]-center[j]
    colors[4*i+j]=Math.round(255*(binary[at+9+j]/255)**2.2)
   }
   colors[i*4+3]=255
 })
 const attributes={POSITION:data(pos,'VEC3',n,5126,{min:min.map((v,i)=>Math.fround(v-center[i])),max:max.map((v,i)=>Math.fround(v-center[i]))}),NORMAL:data(normal,'VEC3',n,5126),COLOR_0:data(colors,'VEC4',n,5121,{normalized:true})}
 for(const [kind,list] of buckets){
   const glass=kind==='glass'
   const material=json.materials.push({name:kind,doubleSided:true,...(glass?{alphaMode:'BLEND'}:{}),pbrMetallicRoughness:{baseColorFactor:[1,1,1,glass?.26:1],metallicFactor:kind==='metal'?.72:.02,roughnessFactor:({glass:.14,metal:.31,satin:.42,matte:.79})[kind]}})-1
   const indices=data(n<65536?Uint16Array.from(list):Uint32Array.from(list),'SCALAR',list.length,n<65536?5123:5125)
   json.meshes[0].primitives.push({attributes,material,indices})
 }
 json.buffers.push({byteLength:length})
 const metadata=Buffer.from(JSON.stringify(json)),jLen=(metadata.length+3)&~3
 const header=Buffer.alloc(20);header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+jLen+length,8);header.writeUInt32LE(jLen,12);header.write('JSON',16)
 const dataHeader=Buffer.alloc(8);dataHeader.writeUInt32LE(length);dataHeader.write('BIN\0',4)
 const result=Buffer.concat([header,metadata,Buffer.alloc(jLen-metadata.length,32),dataHeader,...chunks])
 writeFileSync(join(out,key+'.glb'),result)
 assets[key]={name,position:center,dimensions:max.map((v,i)=>Math.max(.001,round(v-min[i]))),groups}
}
model('stage','三间样板房 · 墙体与地板',[0,43,45,137])
model('stageRoof','样板房 · 坡屋顶',[97,98,99])
for(let i=0;i<3;i++)model('door'+i,['客厅门','卧室门','厨房门'][i],[36+i*2,134+i])
model('porchDoor','别墅入户门',[42])
model('entrance','门廊绿植',[46])
model('fence','庭院围栏',[48])
for(let i=0;i<3;i++)model(['rooms','bedroom','kitchen'][i],['样板客厅 · 陈设','样板卧室 · 陈设','样板厨房 · 陈设'][i],[49],i)
model('everyday','日常 · 样板间装饰',[59])
model('potted','盆栽',[81])
model('great','挑空客厅 · 陈设',[50,51])
model('loft','楼上陈设',[52])
model('pavilion','庭院凉亭',[54])
model('base','别墅 · 门廊与主体',[55])
model('camaro','庭院轿车',[87,138])
model('landscape','庭院树木与灌木',[88])
model('roof','别墅 · 主屋顶',[89,90,95,96])
model('hip','车库 · 四坡顶',[91,92])
model('gable','车库 · 双坡顶',[93,94])
model('parcel','地块与车道',[101])
model('stair','楼梯与扶手',[102,103])
model('floor','二层楼面',[105])
model('upper','二层外墙与窗组',[106,108,109,140])
model('facade','一层立面与窗组',[107,139])
model('neighbors','远景街区',[117])
model('horizon','街对面 · 远景住宅',[117],'block')
model('curtain1','客厅窗帘',[10,11,12,118,119])
model('curtain2','卧室窗帘',[14,15,16,120,121])
model('curtain3','厨房窗帘',[17,18,19,122,123])
model('curtain4','别墅落地窗帘',[22,25,28,124,127])
model('curtain5','别墅二层窗帘',[23,24,26,27,29,31,32,33,34,35,125,126,128,129,130,131,132,133])
model('wreath','圣诞花环',[37])
model('wreath2','卧室花环',[39])
model('wreath3','厨房花环',[41])
for(const [i,title,inside,exterior,lawn] of [
 [1,'圣诞',[60,61,62,63,64],[65,67],[66]],
 [2,'万圣节',[68,69,70,71],[72,74],[73]],
 [3,'独立日',[75,76,77,78],[79],[80]]
]){
 model('inside'+i,title+' · 室内陈设',inside)
 model('trim'+i,title+' · 建筑装饰',exterior)
 model('lawn'+i,title+' · 草坪装饰',lawn,i===3?'yard':undefined)
 if(i===3)model('bunting',title+' · 旗帜与挂饰',lawn,'trim')
}
const lights=[]
function wires(group,channel,label,limit=.62){
 const [,,,start,n]=cfg.parts[group]
 let points=[]
 const save=()=>{if(points.length>1)lights.push({channel,label,points,group});points=[]}
 for(let i=start;i<start+n;i++){
  const p=axes([0,1,2].map(j=>binary.readFloatLE(starBase+20*i+4*j)))
  if(points.length&&(points.length>=500||Math.hypot(...p.map((v,k)=>v-points.at(-1)[k]))>limit)) save()
  points.push(p)
 }
 save()
}
for(const i of [2,3,4,5,6])wires(i,'eave',['别墅高檐','门廊低檐','车库四坡檐','车库山墙檐','样板房檐'][i-2])
wires(100,'porch','门廊 S14')
for(const g of cfg.ground5)lights.push({channel:'path',label:g.label,points:g.centers.map(axes),group:57})
wires(7,'column','门柱',.4);wires(104,'tree','树干',.52);wires(47,'fence','围栏')
for(const i of [115,116])wires(i,'window','窗框',.4)
// Dense LED networks have no ordered cable in the original. Keep the exact
// surveyed centres in small instanced batches instead of joining random dots.
function dots(group,channel,label,festival){
 const [,,,start,n]=cfg.parts[group]
 for(let i=0;i<n;i+=500){
  const points=Array.from({length:Math.min(n-i,500)},(_,k)=>axes([0,1,2].map(j=>binary.readFloatLE(starBase+20*(start+i+k)+4*j))))
  if(points.length===1){lights.at(-1).points.push(points[0]);continue}
  lights.push({channel,label,points,group,dots:true,festival})
 }
}
dots(1,'bush','灌木灯网')
dots(8,'crown','树冠挂灯')
for(const i of [9,13,20,21,30])dots(i,'curtain','窗帘灯')
for(const i of [102,103])dots(i,'stair','楼梯灯')
dots(53,'gazebo','凉亭灯')
dots(44,'window','样板房窗灯')
for(const i of [37,39,41,60,61,62,63,64,65,66,67,68,69,72,73,75,76,79,80])dots(i,'holiday','节日饰灯',i<68?1:i<75?2:3)
const beams=cfg.beams.map(b=>({name:b.name,group:b.group,a:axes(b.a),b:axes(b.b),normal:[b.normal[0],0,-b.normal[1]],offset:b.offset,count:b.n}))
const meta={sourceHash:createHash('sha256').update(source).digest('hex'),assets,lights,beams}
await MeshoptEncoder.ready
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder})
for(const key of Object.keys(assets)){
 const path=join(out,key+'.glb')
 const doc=await io.read(path)
 doc.setLogger(new Logger(Logger.Verbosity.ERROR))
 await doc.transform(meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16}))
 await io.write(path,doc)
}
writeFileSync(new URL('../apps/editor/lib/backlot/oak7.json',import.meta.url),JSON.stringify(meta))
console.log(Object.keys(assets).length,'GLB assets,',lights.length,'light runs')
