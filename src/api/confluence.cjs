'use strict';
const { CommitraError } = require('./grant-service.cjs');

const fail = (code, message) => { throw new CommitraError(code, message); };

function pageId(value) {
  if (typeof value !== 'string' || !/^\d{1,24}$/.test(value.trim()))
    fail('INVALID_INPUT', 'Enter the numeric Confluence page ID from its URL.');
  return value.trim();
}

// Extract visible text from ADF; never render HTML, follow links or resolve macros.
function adfText(value) {
  let doc;
  try { doc = typeof value === 'string' ? JSON.parse(value) : value; }
  catch { fail('CONFLUENCE_ERROR', 'The page has invalid document content.'); }
  if (!doc || doc.type !== 'doc') fail('CONFLUENCE_ERROR', 'The page has no readable document content.');
  const blocks = new Set(['paragraph', 'heading', 'listItem', 'tableCell', 'tableHeader', 'tableRow', 'blockquote', 'codeBlock']);
  function visit(node, depth = 0) {
    if (depth > 80) fail('INVALID_INPUT', 'This Confluence document is too deeply nested.');
    if (!node || typeof node !== 'object') return '';
    if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
    if (node.type === 'hardBreak') return '\n';
    const children = Array.isArray(node.content) ? node.content.map(child => visit(child, depth + 1)).join('') : '';
    return children + (blocks.has(node.type) ? '\n' : '');
  }
  return visit(doc).replace(/\n{3,}/g, '\n\n').trim();
}

function createConfluenceAdapter({ api, route, siteUrl }) {
  async function getPage(value, { body = false } = {}) {
    const id = pageId(value);
    let response;
    try {
      response = await api.asUser().requestConfluence(
        body ? route`/wiki/api/v2/pages/${id}?body-format=atlas_doc_format` : route`/wiki/api/v2/pages/${id}`,
        { headers: { Accept: 'application/json' } });
    } catch {
      fail('CONFLUENCE_UNAVAILABLE', 'Cannot connect to Confluence. Check that the app is connected and you have access.');
    }
    if ([401,403,404].includes(response.status)) fail('CONFLUENCE_ACCESS', 'The Confluence page is unavailable or you do not have permission to view it.');
    if (response.status === 429) fail('BUSY', 'Confluence is rate limiting requests. Try again shortly.');
    if (!response.ok) fail('CONFLUENCE_ERROR', 'Confluence could not read the page (HTTP ' + response.status + ').');
    const data = await response.json();
    if (String(data.id) !== id || !Number.isSafeInteger(data.version?.number) || data.status !== 'current') {
      fail('CONFLUENCE_ERROR', 'Confluence did not return a published page and version.');
    }
    let url = '/wiki/pages/viewpage.action?pageId=' + id;
    // The API response or Forge context supplies the same-site base.
    try {
      const base = new URL(siteUrl || data._links?.base);
      if (base.protocol === 'https:' && base.hostname !== 'api.atlassian.com') {
        const webui = data._links?.webui;
        const path = typeof webui === 'string' && /^\/(?!\/)/.test(webui) ? (webui.startsWith('/wiki/') ? webui : '/wiki' + webui) : '/wiki/pages/viewpage.action?pageId=' + id;
        url = new URL(path, base.origin).toString();
      }
    } catch { url = '/wiki/pages/viewpage.action?pageId=' + id; }
    const result = { pageId: id, title: String(data.title || 'Confluence page').slice(0, 500), url, version: data.version.number };
    if (body) {
      const raw = data.body?.atlas_doc_format?.value;
      if (Buffer.byteLength(typeof raw === 'string' ? raw : JSON.stringify(raw ?? null)) > 500000)
        fail('INVALID_INPUT', 'This page is too large. Import a smaller agreement page.');
      result.text = adfText(raw);
      if (!result.text || Buffer.byteLength(result.text) > 40000)
        fail('INVALID_INPUT', 'Use a page with readable agreement text of at most 40 KB.');
    }
    return result;
  }
  return { getPage };
}
module.exports = { createConfluenceAdapter, adfText, pageId };
