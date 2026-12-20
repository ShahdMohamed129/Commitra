'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createPdfImporter}=require('../src/api/pdf.cjs');
test('actual unpdf extracts both pages of a real PDF fixture',async()=>{
 const pdfBase64=fs.readFileSync(path.join(__dirname,'../fixtures/research-grant.pdf')).toString('base64');
 const result=await createPdfImporter().extract({fileName:'research-grant.pdf',pdfBase64});
 assert.equal(result.pdfRef.pageCount,2);
 assert.match(result.sourceText,/300 distinct participants/);
 assert.match(result.sourceText,/10 distinct workshops/);
 assert.match(result.sourceText,/final narrative report/);
});
