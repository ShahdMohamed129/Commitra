// Frontend service checks using Node's built-in test runner.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/services.js','utf8'),context);
const service = context.window.CommitraServices;
const requirements = () => service.initialRequirements().map(r => ({...r,confirmed:true}));
test('initial demo findings', () => {
  const r = service.verify(service.parseCSV(service.sampleCSV(false)),requirements(),'initial.csv');
  assert.equal(r.total,500); assert.equal(r.unique,437); assert.equal(r.repeated,63);
  assert.equal(r.workshops,25); assert.equal(r.paired,391);
  assert.equal(r.findings[0].gap,63); assert.equal(r.findings[1].gap,0); assert.equal(r.findings[2].gap,46);
});
test('updated demo findings', () => {
  const r = service.verify(service.parseCSV(service.sampleCSV(true)),requirements(),'updated.csv');
  assert.equal(r.total,563); assert.equal(r.unique,500); assert.equal(r.workshops,25); assert.equal(r.paired,500);
  assert.ok(r.findings.every(f => f.status === 'Supported by records'));
});
test('invalid CSV is rejected', () => {
  for (const value of ['', 'a,b\n1,2', 'participant_id,workshop_id,pre_assessment,post_assessment\n', '"unterminated'])
    assert.throws(() => service.parseCSV(value));
});
test('unconfirmed requirements are excluded', () => {
  const r = service.verify(service.parseCSV(service.sampleCSV()),service.initialRequirements(),'demo.csv');
  assert.equal(r.findings.length,0);
});
test('follow-ups reuse existing local tasks', () => {
  const f = {id:'reach',name:'Participant Reach'};
  const first = service.createFollowup(f,'Collect records',[]);
  const second = service.createFollowup(f,'Collect records',[first.task]);
  assert.equal(first.reused,false); assert.equal(second.reused,true); assert.equal(second.task.key,'DEMO-2');
});
