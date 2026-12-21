'use strict';
const { test }=require('node:test');
const assert=require('node:assert/strict');
const {createPdfImporter,decodePdf}=require('../src/api/pdf.cjs');
const {createGrantService,envelope,CommitraError}=require('../src/api/grant-service.cjs');
const {makePdf,lines}=require('./pdf-fixture.cjs');
const pdfBase64=makePdf().toString('base64');
const fileName='research-grant.pdf';
const quote='The grantee must document at least 300 distinct participants.';
const rule={id:'reach',clause:'7.1',quote,kind:'unique_people',minimum:300,due:null,confirmed:true};
const mock=()=>createPdfImporter({readPages:async()=>lines.map(page=>page.join('\n'))});
test('PDF upload validates filename, encoding, magic bytes and size',()=>{
 assert.equal(decodePdf(fileName,pdfBase64).subarray(0,5).toString(),'%PDF-');
 assert.throws(()=>decodePdf('a.txt',pdfBase64),{code:'INVALID_INPUT'});
 assert.throws(()=>decodePdf(fileName,'not base64'),{code:'INVALID_PDF'});
 assert.throws(()=>decodePdf(fileName,Buffer.from('not a PDF').toString('base64')),{code:'INVALID_PDF'});
 assert.throws(()=>decodePdf(fileName,'A'.repeat(320004)),{code:'PDF_TOO_LARGE'});
});
test('PDF importer builds page offsets and digest and rejects scans, blank pages, large text',async()=>{
 const output=await mock().extract({fileName,pdfBase64});
 assert.equal(output.pdfRef.pageCount,2);
 assert.equal(output.pdfRef.sha256.length,64);
 assert.equal(output.sourceText.slice(output.pdfRef.pages[1].start,output.pdfRef.pages[1].end),lines[1].join('\n'));
 for(const [pages,code] of [[[''],'PDF_NO_TEXT'],[['text',''],'PDF_PARTIAL_TEXT'],[['a'.repeat(40001)],'PDF_TOO_LARGE']])
  await assert.rejects(createPdfImporter({readPages:async()=>pages}).extract({fileName,pdfBase64}),{code});
});
function setup() {
 const map=new Map(); let denied=false;
 const service=createGrantService({pdfImporter:mock(),jira:{getIssue:async()=>{if(denied)throw new CommitraError('ACCESS_DENIED','No');return {id:'1',key:'CD-4'};}},store:{get:async key=>map.get(key),set:async(key,value)=>map.set(key,value),acquire:async()=>true,release:async()=>{}}});
 const call=(name,payload)=>envelope(()=>service[name]({issueKey:'CD-4',...payload}));
 return {call,map,deny:()=>denied=true};
}
test('reviewed PDF is saved with page references, without raw bytes, and supports updates to reviewed rules',async()=>{
 const x=setup();
 const imported=(await x.call('importPdf',{pdfFileName:fileName,pdfBase64})).data;
 const payload={pdfFileName:fileName,pdfBase64,sourceText:imported.sourceText,rules:[rule]};
 const saved=await x.call('saveRules',payload);
 assert.equal(saved.ok,true,JSON.stringify(saved));
 assert.deepEqual(saved.data.rules[0].sourcePages,[1]);
 assert.equal(JSON.stringify([...x.map.values()]).includes(pdfBase64),false);
 assert.equal((await x.call('getGrant',{})).data.pdfRef.pageCount,2);
 const contradictory=await x.call('saveRules',{sourceText:imported.sourceText,rules:[{...rule,minimum:301}],revision:saved.data.revision});
 assert.equal(contradictory.error.code,'INVALID_INPUT');
 assert.match(contradictory.error.message,/300/);
 assert.equal((await x.call('getGrant',{})).data.revision,saved.data.revision);
 assert.equal((await x.call('saveRules',{sourceText:imported.sourceText,rules:[{...rule,confirmed:false}],revision:saved.data.revision})).ok,true);
 assert.equal((await x.call('saveRules',{sourceText:'fake',rules:[rule]})).error.code,'PDF_SOURCE_MISMATCH');
 x.deny();
 assert.equal((await x.call('importPdf',{pdfFileName:fileName,pdfBase64})).error.code,'ACCESS_DENIED');
});
test('PDF save rejects fabricated text and cross-page quote',async()=>{
 const x=setup();
 const imported=(await x.call('importPdf',{pdfFileName:fileName,pdfBase64})).data;
 const p={pdfFileName:fileName,pdfBase64,sourceText:imported.sourceText,rules:[rule]};
 assert.equal((await x.call('saveRules',{...p,sourceText:'fake'})).error.code,'PDF_SOURCE_MISMATCH');
 const cross=lines[0].at(-1)+' '+lines[1][0];
 assert.equal((await x.call('saveRules',{...p,rules:[{...rule,quote:cross}]})).error.code,'INVALID_INPUT');
});
