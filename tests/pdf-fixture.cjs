'use strict';
// Minimal synthetic two-page PDF fixture using standard Helvetica text.
const fs=require('node:fs');
const path=require('node:path');
const lines=[
 ['Section 7.1 - Research participant coverage','The grantee must document at least 300 distinct participants.','Section 7.2 - Workshops','The grantee must document at least 10 distinct workshops.'],
 ['Section 7.3 - Assessments','Evidence of both a pre-assessment and a post-assessment is required','for every distinct participant.','Section 7.4 - Reporting','The laboratory must submit a final narrative report.']
];
function makePdf() {
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>'];
 for (let i=0;i<lines.length;i++) {
  const stream='BT /F1 11 Tf 50 760 Td 16 TL\n'+lines[i].map((line,j)=>(j?'T* ':'')+'('+line.replace(/[\\()]/g,'\\$&')+') Tj').join('\n')+'\nET';
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 7 0 R >> >> /Contents '+(4+i*2)+' 0 R >>');
  objects.push('<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream');
 }
 objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
 let out='%PDF-1.4\n';const offsets=[0];
 objects.forEach((obj,i)=>{offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';});
 const xref=Buffer.byteLength(out);
 out+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return Buffer.from(out,'ascii');
}
if(require.main===module)fs.writeFileSync(path.join(__dirname,'../fixtures/research-grant.pdf'),makePdf());
module.exports={makePdf,lines};
