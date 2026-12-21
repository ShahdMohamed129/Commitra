'use strict';

// Shared by the Custom UI, manual save resolver, and Rovo validation.
// Only recognize unambiguous, literal minimums for the selected evidence unit.
// Complex or ambiguous clauses still require human interpretation.
function explicitMinimum(rule) {
  const patterns = {
    unique_people: /\b(?:at least|no fewer than|minimum of)\s+(\d{1,3}(?:,\d{3})+|\d+)\s+(?:(?:distinct|unique)\s+)?(?:participants?|people|persons?)\b/gi,
    workshops: /\b(?:at least|no fewer than|minimum of)\s+(\d{1,3}(?:,\d{3})+|\d+)\s+(?:(?:distinct|unique|separate)\s+)?workshops?\b/gi,
    paired_assessments: /\b(?:at least|no fewer than|minimum of)\s+(\d{1,3}(?:,\d{3})+|\d+)\s+assessment pairs?\b/gi,
  };
  const pattern = patterns[rule.kind];
  if (!pattern || typeof rule.quote !== 'string') return null;
  const targets = [...new Set([...rule.quote.matchAll(pattern)].map(match => Number(match[1].replace(/,/g, ''))))];
  return targets.length === 1 && Number.isSafeInteger(targets[0]) ? targets[0] : null;
}

function targetMismatch(rule) {
  const minimum = explicitMinimum(rule);
  return minimum !== null && rule.minimum !== minimum ? minimum : null;
}

module.exports = { explicitMinimum, targetMismatch };
