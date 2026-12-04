// Evaluate the requested entry independently of automatic quality policy and game motion.
export function entryResult(origin, requested, documentStart, current, quality) {
  const doc=new URL(documentStart), input=new URL(requested), final=new URL(current);
  const plain = url => url.origin===origin && url.pathname==='/' && !url.search && !url.hash;
  const autoFlag = quality?.source==='auto' && ['low','medium'].includes(quality.level) &&
    final.search === '?quality='+quality.level;
  return {requested,documentStart,current,qualityFlagAddedByPage:plain(doc) && autoFlag,
    passed:plain(input) && plain(doc) && final.origin===origin && final.pathname==='/' &&
      !final.hash && (!final.search || autoFlag)};
}

export function qualityResult(click, latest) {
  const available=!!click && !!latest;
  const stepped=available && (latest.step>0 || latest.pixelRatio<click.pixelRatio || latest.level!==click.level);
  return {onClick:click,latest,runtimeReduction:!available?'unknown':stepped?'observed':'none observed',
    highQualityCoverage:!available?'unknown':click.level!=='high'?'not demonstrated on '+click.level+' tier':
      stepped?'reduced during run':'High tier exercised; pixel parity and hardware performance remain unverified'};
}
