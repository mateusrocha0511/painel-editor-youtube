(function(root) {
  'use strict';
  const HOUR = 3600000, DAY = 24 * HOUR;
  const indexes = new WeakMap();
  function indexFor(snapshots) {
    if (indexes.has(snapshots)) return indexes.get(snapshots);
    const index = new Map();
    for (const row of snapshots) {
      const t = Date.parse(row.collectedAt);
      if (!Number.isFinite(t) || !Number.isFinite(Number(row.viewCount)) || row.viewCount === null) continue;
      if (!index.has(row.channelId)) index.set(row.channelId, []);
      index.get(row.channelId).push({...row, t});
    }
    for (const rows of index.values()) {
      rows.sort((a,b) => a.t - b.t);
      let anomalies = 0;
      rows.forEach((r,i) => { if(i && Number(r.viewCount) < Number(rows[i-1].viewCount)) anomalies++; r.anomalies = anomalies; });
    }
    indexes.set(snapshots, index);
    return index;
  }
  function atOrBefore(rows, target) {
    let low=0, high=rows.length;
    while(low<high) { const mid=(low+high)>>>1; if(rows[mid].t<=target) low=mid+1; else high=mid; }
    return rows[low-1];
  }
  function windowDelta(snapshots, channelId, days, end = Date.now(), tolerance = 6 * HOUR) {
    const endTime = Number(end), startTime = endTime - days * DAY;
    const rows = indexFor(snapshots).get(channelId) || [];
    const first = atOrBefore(rows,startTime);
    const last = atOrBefore(rows,endTime);
    if (!first || !last || first === last || startTime - Date.parse(first.collectedAt) > tolerance || endTime - Date.parse(last.collectedAt) > tolerance) {
      return { sufficient: false, reason: 'Dados insuficientes', first: rows[0]?.collectedAt, last: rows.at(-1)?.collectedAt };
    }
    if (last.anomalies > first.anomalies || Number(last.anomalyCount || 0) > Number(first.anomalyCount || 0)) {
      return { sufficient: false, anomaly: true, reason: 'Contador revisado pelo YouTube' };
    }
    return { sufficient: true, views: Number(last.viewCount) - Number(first.viewCount), first: first.collectedAt, last: last.collectedAt, approximate: Date.parse(first.collectedAt) !== startTime || Date.parse(last.collectedAt) !== endTime };
  }
  function rpmFor(channel, settings = {}) {
    const options = [[settings[channel.id], 'Canal'], [settings.niche?.[channel.niche], 'Nicho'], [settings.country?.[channel.country], 'País do canal'], [settings.language?.[channel.language], 'Idioma'], [settings.default, 'Padrão configurado']];
    for (const [raw, source] of options) {
      if (raw === undefined || raw === null || raw === '') continue;
      const value = typeof raw === 'number' ? { min: raw, avg: raw, max: raw } : raw;
      if (value && ['min','avg','max'].every(k => typeof value[k] === 'number' && Number.isFinite(value[k]) && value[k] >= 0) && value.min <= value.avg && value.avg <= value.max) return {...value, source};
    }
    return null;
  }
  function estimate(channel, snapshots, settings, days, end) {
    const delta = windowDelta(snapshots, channel.id, days, end), rpm = rpmFor(channel, settings);
    if (!delta.sufficient || !rpm) return { ...delta, rpm, revenue: null, reason: delta.sufficient ? 'Configurar RPM' : delta.reason };
    return {...delta, rpm, revenue: delta.views / 1000 * rpm.avg, low: delta.views / 1000 * rpm.min, high: delta.views / 1000 * rpm.max};
  }
  function parseCsv(text) {
    const rows = []; let row = [], value = '', quoted = false;
    text = text.replace(/^\uFEFF/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') { if (quoted && text[i+1] === '"') { value += '"'; i++; } else quoted = !quoted; }
      else if (ch === ',' && !quoted) { row.push(value); value = ''; }
      else if ((ch === '\n' || ch === '\r') && !quoted) { if (ch === '\r' && text[i+1] === '\n') i++; row.push(value); if (row.some(v => v.trim())) rows.push(row); row = []; value = ''; }
      else value += ch;
    }
    if (quoted) throw new Error('CSV com aspas não fechadas.');
    row.push(value); if (row.some(v => v.trim())) rows.push(row);
    if (!rows.length) throw new Error('CSV vazio.');
    const headers = rows.shift().map(v => v.trim());
    if (!headers.includes('name') || new Set(headers).size !== headers.length) throw new Error('CSV exige coluna name e cabeçalhos únicos.');
    return rows.map(row => { if (row.length !== headers.length) throw new Error('Quantidade de colunas inconsistente.'); return Object.fromEntries(headers.map((h,i) => [h,row[i].trim()])); });
  }
  function csvCell(value) { const text = String(value ?? ''); return '"' + (/^[=+\-@\t\r]/.test(text) ? "'" : '') + text.replaceAll('"','""') + '"'; }
  const api = { windowDelta, rpmFor, estimate, parseCsv, csvCell, DAY };
  if (typeof module !== 'undefined') module.exports = api;
  else root.OrganizerMetrics = api;
})(typeof window === 'undefined' ? globalThis : window);
