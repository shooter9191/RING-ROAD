// These are activation-specific artifacts, not the older generic inventory or an enrollment request.
export const markedOfficial=r=>!!r && (Object.hasOwn(r,'officialDynasty') ||
 ['officialActivation','officialSummers'].some(k=>Object.hasOwn(r.league||{},k)) ||
 r.league?.contractLedger?.activationSchema===1);
