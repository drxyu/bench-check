// glasses/lib/config.js
// Build-time values. tools/pack-glasses.js rewrites this file in the packed copy (build stamp, laptop link URL,
// the laptop's zone offset so lens times match the stage even if the glasses run on UTC).

export const BUILD = 'dev';
export const LINK_URL = '';
export const TZ_OFFSET_MIN = null;
