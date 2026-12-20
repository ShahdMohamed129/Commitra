'use strict';
const { createHash } = require('node:crypto');
const { CommitraError } = require('./grant-service.cjs');
const MAX_BYTES = 240000;
const MAX_PAGES = 20;
const MAX_TEXT = 40000;
const fail = (code, message) => { throw new CommitraError(code,message); };

function decodePdf(fileName, pdfBase64) {
  if (typeof fileName !== 'string' || fileName.length > 160 || !/\.pdf$/i.test(fileName) || /[\\/\x00-\x1f]/.test(fileName))
    fail('INVALID_INPUT','Choose a PDF with a valid filename.');
  if (typeof pdfBase64 !== 'string' || !pdfBase64.length || pdfBase64.length > Math.ceil(MAX_BYTES/3)*4)
    fail('PDF_TOO_LARGE','Choose a text-based PDF of at most 240 KB.');
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(pdfBase64))
    fail('INVALID_PDF','The PDF upload is not valid base64.');
  const bytes = Buffer.from(pdfBase64,'base64');
  if (bytes.length > MAX_BYTES) fail('PDF_TOO_LARGE','Choose a PDF of at most 240 KB.');
  if (!bytes.subarray(0,5).equals(Buffer.from('%PDF-'))) fail('INVALID_PDF','This file is not a PDF.');
  return bytes;
}

// unpdf bundles a serverless PDF.js build. Do not render images, execute PDF
// actions, open URLs, or persist the binary. Parse only the text layer.
async function readPdfPages(bytes) {
  const { getDocumentProxy, extractText } = await import('unpdf');
  let pdf;
  try {
    pdf = await getDocumentProxy(Uint8Array.from(bytes), {
      isEvalSupported:false, useSystemFonts:false, disableFontFace:true,
      useWorkerFetch:false, stopAtErrors:true, maxImageSize:1000000,
    });
    if (pdf.numPages > MAX_PAGES) fail('PDF_TOO_LARGE','Choose a PDF with at most 20 pages.');
    const result = await extractText(pdf,{mergePages:false});
    return result.text;
  } catch(error) {
    if (error instanceof CommitraError) throw error;
    if (error?.name === 'PasswordException') fail('PDF_ENCRYPTED','Password-protected PDFs are not supported. Upload an authorized unencrypted copy.');
    fail('INVALID_PDF','Could not read the PDF text layer. The file may be damaged or unsupported.');
  } finally {
    if(pdf) { try { await pdf.loadingTask.destroy(); } catch { /* cleanup only */ } }
  }
}

function createPdfImporter({ readPages = readPdfPages } = {}) {
  async function extract({fileName,pdfBase64}) {
    const bytes = decodePdf(fileName,pdfBase64);
    const digest = createHash('sha256').update(bytes).digest('hex');
    const rawPages = await readPages(bytes);
    if (!Array.isArray(rawPages) || !rawPages.length || rawPages.length > MAX_PAGES)
      fail('INVALID_PDF','The PDF did not return a supported page list.');
    let text = '';
    const pages = [];
    for (const [i,raw] of rawPages.entries()) {
      if (typeof raw !== 'string') fail('INVALID_PDF','The PDF text layer could not be read.');
      const page = raw.replace(/\r\n?/g,'\n').replace(/\u0000/g,'').trim();
      if (i) text += '\n\n';
      const start = text.length;
      text += page;
      if (Buffer.byteLength(text,'utf8') > MAX_TEXT) fail('PDF_TOO_LARGE','Extracted text exceeds 40 KB. Split the agreement into smaller PDFs.');
      pages.push({page:i+1,start,end:text.length,hasText:!!page});
    }
    if (!text.trim()) fail('PDF_NO_TEXT','No readable text was found. Scanned PDFs require OCR, which is not supported.');
    const emptyPages = pages.filter(p=>!p.hasText).map(p=>p.page);
    // Refuse partial scans: missing pages could contain obligations.
    if (emptyPages.length) fail('PDF_PARTIAL_TEXT','Pages '+emptyPages.join(', ')+' contain no readable text. Upload a complete text-based PDF or review the agreement manually.');
    return {sourceText:text,pdfRef:{fileName,sha256:digest,pageCount:pages.length,pages},warnings:['Text extraction may miss complex layouts. Review the original pages before confirming obligations.']};
  }
  return {extract};
}

module.exports={createPdfImporter,decodePdf,readPdfPages};
