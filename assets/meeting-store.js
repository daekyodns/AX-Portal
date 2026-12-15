/*
 * 주간회의 저장소 (Supabase) — 본사 주간회의·골프장 주간회의가 함께 씁니다.
 * assets/auth.js 다음에 불러옵니다.
 *
 *   const Storage = MeetingStore('hq');   // 또는 'golf'
 *   await Storage.getDoc(weekKey, unitId)     → 보고서 한 장 (없으면 null). doc._version 에 버전이 붙어 옵니다.
 *   await Storage.saveDoc(weekKey, unitId, d) → 새 버전 번호. 다른 사람이 먼저 저장했으면 MeetingConflict 오류.
 *   await Storage.listYear(2026)              → { 'YYYY-MM-DD': { unitId: doc } }
 *   await Storage.listAll()
 *   await Storage.getLatestBefore(weekKey, unitId)
 */
(function () {
  const db = () => window.AXAuth.client;

  class MeetingConflict extends Error {
    constructor() { super('다른 분이 먼저 수정했습니다. 최신 내용을 다시 불러왔으니 한 번 더 수정해 주세요.'); this.name = 'MeetingConflict'; }
  }

  const fail = (error) => {
    throw new Error(window.AXAuth.explain(error));
  };

  // Supabase는 한 번에 최대 1000줄까지 돌려주므로 나눠서 모두 가져옵니다.
  async function selectAll(build) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await build().range(from, from + 999);
      if (error) fail(error);
      out.push(...data);
      if (data.length < 1000) return out;
    }
  }

  const toMap = (rows) => rows.reduce((m, r) => {
    (m[r.week_key] ||= {})[r.unit_id] = { ...r.doc, _version: r.version };
    return m;
  }, {});

  window.MeetingConflict = MeetingConflict;
  window.MeetingStore = function MeetingStore(kind) {
    const base = (cols) => db().from('meeting_docs').select(cols).eq('kind', kind);
    return {
      async getDoc(weekKey, unitId) {
        const { data, error } = await base('doc, version').eq('week_key', weekKey).eq('unit_id', unitId).maybeSingle();
        if (error) fail(error);
        return data ? { ...data.doc, _version: data.version } : null;
      },

      async saveDoc(weekKey, unitId, doc) {
        const { _version, ...clean } = doc;
        const { data, error } = await db().rpc('save_meeting_doc', {
          p_kind: kind, p_week: weekKey, p_unit: unitId, p_doc: clean, p_version: _version || 0,
        });
        if (error) {
          if (/conflict/i.test(error.message || '')) throw new MeetingConflict();
          fail(error);
        }
        return data;
      },

      async listYear(year) {
        return toMap(await selectAll(() => base('week_key, unit_id, doc, version')
          .gte('week_key', `${year}-01-01`).lte('week_key', `${year}-12-31`).order('week_key')));
      },

      async listAll() {
        return toMap(await selectAll(() => base('week_key, unit_id, doc, version').order('week_key')));
      },

      async getLatestBefore(weekKey, unitId) {
        const { data, error } = await base('doc, version').eq('unit_id', unitId).lt('week_key', weekKey)
          .order('week_key', { ascending: false }).limit(1).maybeSingle();
        if (error) fail(error);
        return data ? { ...data.doc, _version: data.version } : null;
      },
    };
  };
})();
