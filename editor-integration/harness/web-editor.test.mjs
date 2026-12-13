import assert from 'node:assert/strict'
import test from 'node:test'
import { approvedPlan, apply } from './web-editor.mjs'
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const entering = { type:'plan/mode', data:{active:true} }
const call = (name, callId, args = {}) => ({type:'tool/call', data:{name,callId,arguments:JSON.stringify(args)}})
const result = (id, text, isError = false) => ({
  type:'tool/result', data:{message:{toolCallId:id, isError, content:[{type:'text',text}]}},
})
const approved = 'Plan approved — plan mode exited; carry out the plan starting with your next step.'
const draft = [entering,call('set_edit_scope','scope'),result('scope','{"recorded":true}')]
const request = call('exit_plan_mode','review',{plan:'客厅共两张沙发'})

test('the live editor accepts only the recorded scope paired with native approval', () => {
  const events = [...draft, request, result('review',approved)]
  assert.deepEqual(approvedPlan(events),{id:'review',scopeId:'scope',scope:{},text:'客厅共两张沙发'})
  assert.equal(approvedPlan([...events,entering]),undefined)
  assert.equal(approvedPlan([request,result('review',approved)]),undefined)
  assert.equal(approvedPlan([...draft,request,result('other',approved)]),undefined)
  assert.equal(approvedPlan([...draft,request,result('review',approved,true)]),undefined)
  assert.equal(approvedPlan([...draft,request,result('review','The user dismissed the plan review to reply in their own words; plan mode remains active.')]),undefined)
})

test('restore only a scope from a successful native review and keep the admission snapshot stable', () => {
  const scope = {summary:'新建客厅',rooms:['unassigned'],tools:['add_wall','add_zone'],moveExisting:false,removeIds:[],goals:[]}
  const text='# 客厅\n\n```json\n'+JSON.stringify(scope)+'\n```'
  const review=call('exit_plan_mode','old',{plan:text})
  assert.deepEqual(approvedPlan([entering,review,result('old',approved)]),{id:'old',scopeId:'old',scope,text})
  assert.equal(approvedPlan([entering,review,result('old','dismissed')]),undefined)
  assert.equal(approvedPlan([entering,review,result('old',approved,true)]),undefined)
  assert.equal(approvedPlan([entering,request,...draft.slice(1),result('review',approved)]),undefined)
})

test('registered scene tools keep their names across modes and cannot open a review without a recorded scope', async () => {
  const dir=mkdtempSync(join(tmpdir(),'scene-manifest-'))
  const saved=process.env.PASCAL_MANIFEST
  try {
    process.env.PASCAL_MANIFEST=join(dir,'tools.json')
    writeFileSync(process.env.PASCAL_MANIFEST,JSON.stringify(['add_wall','set_edit_scope','update_item'].map(name=>({name,parameters:{type:'object',properties:{}}}))))
    const definitions=new Map()
    let guard
    await apply({on(){},tools:{guard(fn){guard=fn},register(def,opts){definitions.set(def.name,{def,opts})}},planMode:{get:()=>({active:true})}})
    for(const name of ['add_wall','set_edit_scope','update_item']) assert.equal(definitions.get(name)?.opts,undefined)
    const exec=events=>({agent:{session:{snapshotEvents:()=>events}},name:'exit_plan_mode'})
    assert.match(guard(exec([entering])),/set_edit_scope/)
    assert.equal(guard(exec(draft)),undefined)
    await assert.rejects(definitions.get('add_wall').def.execute({},exec(draft)),/计划模式/)
  } finally {
    if(saved===undefined)delete process.env.PASCAL_MANIFEST
    else process.env.PASCAL_MANIFEST=saved
    rmSync(dir,{recursive:true,force:true})
  }
})
