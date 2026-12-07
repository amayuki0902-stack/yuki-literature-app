/**
 * 科目／課程分類同摘要（只根據已有紀錄字段，唔虛構課程內容）
 */

function norm(s) {
  return (s ?? '').toString().trim().replace(/\s+/g, ' ');
}

/** Known LDM course catalogue (code + English/Chinese titles as in folders). */
export const COURSE_CATALOGUE = [
  { id: 'Y1S1-CWP', code: '', name: 'Chinese Writing for Professional', year: 'Year 1 Sem 1', lang: 'zh' },
  { id: 'Y1S1-EPCE', code: '', name: 'Effective Professional Communication in English', year: 'Year 1 Sem 1', lang: 'en' },
  { id: 'Y1S1-ICL', code: '', name: 'Introduction to Communication and Language', year: 'Year 1 Sem 1', lang: 'en' },
  { id: 'Y1S2-CSRCE', code: '', name: 'Contrastive Study and Research of Chinese and English', year: 'Year 1 Sem 2', lang: 'en' },
  { id: 'Y1S2-DTWW', code: '', name: 'Doing Things with Words: The Nature of Human Communication', year: 'Year 1 Sem 2', lang: 'en' },
  { id: 'Y1S2-TW', code: '', name: 'Translation for the Workplace', year: 'Year 1 Sem 2', lang: 'en' },
  { id: 'Y1SU-CCCC', code: '', name: 'Chinese Characters and Chinese Culture', year: 'Year 1 Summer', lang: 'zh' },
  { id: 'Y1SU-MMS', code: '', name: 'Mass Media and Society', year: 'Year 1 Summer', lang: 'en' },
  { id: 'Y2S1-APP', code: '', name: 'Advanced Putonghua for Professional Communication', year: 'Year 2 Sem 1', lang: 'zh' },
  { id: 'Y2S1-DJNR', code: '', name: 'Digital Journalism and News Reporting', year: 'Year 2 Sem 1', lang: 'en' },
  { id: 'Y2S1-EAS', code: '', name: 'English for Academic Studies', year: 'Year 2 Sem 1', lang: 'en' },
  { id: 'Y2S2-DS', code: '', name: 'Digital Storytelling: From Personal Narrative to Corporate Branding', year: 'Year 2 Sem 2', lang: 'en' },
  { id: 'Y2S2-ISC', code: '', name: 'Integrated Strategic Communications', year: 'Year 2 Sem 2', lang: 'en' },
  { id: 'Y2S2-WDM', code: '', name: 'Web Design for Marketers', year: 'Year 2 Sem 2', lang: 'en' },
  { id: 'Y2SU-WMPR', code: '', name: 'Writing for Marketing & PR Purposes in English', year: 'Year 2 Summer', lang: 'en' },
  { id: 'LC4338', code: 'LC4338', name: 'Analysing English and Chinese Discourse in Business Contexts', year: 'Year 3 Sem 1', lang: 'en' },
  { id: 'LCS4790', code: 'LCS4790', name: 'Cantonese and Local Culture', year: 'Year 3 Sem 1', lang: 'zh' },
  { id: 'Y3S1-CCCS', code: '', name: 'Chinese Communication for College Students (Cantonese Version)', year: 'Year 3 Sem 1', lang: 'zh' },
  { id: 'LC4785', code: 'LC4785', name: 'Independent Study / IS Workshop', year: 'Year 3', lang: 'en' },
];

const NAME_TO_ID = new Map();
for (const c of COURSE_CATALOGUE) {
  NAME_TO_ID.set(norm(c.name).toLowerCase(), c.id);
  if (c.code) {
    NAME_TO_ID.set(c.code.toLowerCase(), c.id);
    NAME_TO_ID.set(c.code.replace(/^LCS/, 'LC').toLowerCase(), c.id);
    NAME_TO_ID.set(('LCS' + c.code.replace(/^LC/, '')).toLowerCase(), c.id);
  }
}
// aliases from import
NAME_TO_ID.set('lcs4790 / lc4790', 'LCS4790');
NAME_TO_ID.set('lc4790', 'LCS4790');
NAME_TO_ID.set('is / lc4785', 'LC4785');
NAME_TO_ID.set('digital journalism and news reporting', 'Y2S1-DJNR');

export function catalogueById(id) {
  return COURSE_CATALOGUE.find((c) => c.id === id) || null;
}

/**
 * Resolve a stable courseId from entry fields.
 */
export function resolveCourseId(entry) {
  if (!entry) return '';
  if (entry.courseId && catalogueById(entry.courseId)) return entry.courseId;
  const tagBlob = [...(entry.tags || []), entry.notes || '', entry.title || ''].join(' ');
  const raw = norm(entry.course || entry.courseName || '');
  if (!raw) {
    if (/LCS4790|LC4790/i.test(tagBlob)) return 'LCS4790';
    if (/LC4338/i.test(tagBlob)) return 'LC4338';
    if (/LC4785/i.test(tagBlob)) return 'LC4785';
    if (/Chinese Communication for College Students/i.test(tagBlob)) return 'Y3S1-CCCS';
    return '';
  }
  const lower = raw.toLowerCase();
  if (NAME_TO_ID.has(lower)) return NAME_TO_ID.get(lower);
  // code at start: LC4338 ...
  const m = raw.match(/\b(LCS?\d{4})\b/i);
  if (m) {
    const code = m[1].toUpperCase().replace(/^LC(?!S)/, (x) => (raw.toUpperCase().includes('LCS4790') || /cantonese/i.test(raw) ? 'LCS' + x.slice(2) : x));
    // normalize LC4790 -> LCS4790, LCS4338 unlikely
    if (/^LC4790$/i.test(m[1]) || /^LCS4790$/i.test(m[1])) return 'LCS4790';
    if (/^LC4338$/i.test(m[1]) || /^LCS4338$/i.test(m[1])) return 'LC4338';
    if (/^LC4785$/i.test(m[1])) return 'LC4785';
    const hit = NAME_TO_ID.get(m[1].toLowerCase());
    if (hit) return hit;
  }
  // fuzzy contains catalogue name
  for (const c of COURSE_CATALOGUE) {
    if (lower.includes(norm(c.name).toLowerCase())) return c.id;
  }
  // fallback slug
  return 'OTHER:' + raw;
}

export function courseLabel(entryOrId) {
  const id = typeof entryOrId === 'string' ? entryOrId : resolveCourseId(entryOrId);
  const cat = catalogueById(id);
  if (cat) return cat.code ? `${cat.code} · ${cat.name}` : cat.name;
  if (typeof entryOrId === 'object' && entryOrId) {
    return norm(entryOrId.courseName || entryOrId.course) || id;
  }
  return id.replace(/^OTHER:/, '');
}

export function listCourses(entries) {
  const map = new Map();
  for (const e of entries || []) {
    const id = resolveCourseId(e);
    if (!id) continue;
    if (!map.has(id)) {
      const cat = catalogueById(id);
      map.set(id, {
        id,
        code: cat?.code || e.courseCode || '',
        name: cat?.name || e.courseName || norm(e.course) || id,
        year: cat?.year || '',
        lang: cat?.lang || '',
        count: 0,
        types: { reading: 0, lecture: 0, ownWork: 0 },
      });
    }
    const row = map.get(id);
    row.count += 1;
    if (row.types[e.type] != null) row.types[e.type] += 1;
  }
  return [...map.values()].sort((a, b) => {
    const ya = a.year || 'ZZZ';
    const yb = b.year || 'ZZZ';
    if (ya !== yb) return ya.localeCompare(yb, 'en');
    return (a.code || a.name).localeCompare(b.code || b.name, 'en');
  });
}

export function entriesForCourse(entries, courseId) {
  if (!courseId) return entries || [];
  return (entries || []).filter((e) => resolveCourseId(e) === courseId);
}

/**
 * Evidence-based course summary from entry titles/tags/theories only.
 * Does not invent syllabus claims.
 */
export function summarizeCourse(entries, courseId) {
  const list = entriesForCourse(entries, courseId);
  const cat = catalogueById(courseId);
  const label = courseLabel(courseId);
  if (!list.length) {
    return {
      label,
      evidenceNote: '未有屬於呢個科目嘅紀錄。',
      paragraphs: [],
      themes: [],
      theories: [],
      counts: { total: 0, reading: 0, lecture: 0, ownWork: 0 },
    };
  }

  const counts = { total: list.length, reading: 0, lecture: 0, ownWork: 0 };
  const theories = new Set();
  const tags = new Set();
  const titleBits = [];
  for (const e of list) {
    if (counts[e.type] != null) counts[e.type] += 1;
    (e.theories || []).forEach((t) => theories.add(t));
    (e.tags || []).forEach((t) => {
      if (!['LDM', '課堂筆記', '自己嘅作業', '閱讀材料', 'Year1'].includes(t)) tags.add(t);
    });
    if (e.title) titleBits.push(e.title);
  }

  // Theme hints only from recurring keywords in titles (very conservative)
  const themeKeywords = [
    ['粵語', /粵語|Cantonese/i],
    ['香港中文／本土', /香港中文|本土|三及第|Hong Kong/i],
    ['話語分析／SFL', /Discourse|Metafunction|Ideational|Interpersonal|SFL|Field|Tenor|Mode|話語/i],
    ['翻譯／專名', /Translation|翻譯|Racehorse|專名/i],
    ['媒體／電視／流行曲', /電視|廣播|流行曲|Media|Journalism|Storytelling/i],
    ['作業／測驗／專題', /Assignment|Test|Project|學期論文|Workshop|Outline|Presentation/i],
  ];
  const themes = [];
  for (const [name, re] of themeKeywords) {
    if (titleBits.some((t) => re.test(t))) themes.push(name);
  }

  const paragraphs = [];
  paragraphs.push(
    `${label}${cat?.year ? `（${cat.year}）` : ''}：資料庫入面有 ${counts.total} 筆相關紀錄` +
      `（課堂筆記 ${counts.lecture}、論文／閱讀 ${counts.reading}、自己嘅作業 ${counts.ownWork}）。`
  );

  if (themes.length) {
    paragraphs.push(`由檔名／標題可見嘅主題方向：${themes.join('、')}。`);
  }
  if (theories.size) {
    paragraphs.push(`紀錄入面出現過嘅 Theory／概念（保持原來語言，唔自動翻譯）：${[...theories].join('；')}。`);
  }

  // Sample lecture titles (evidence)
  const lectureTitles = list
    .filter((e) => e.type === 'lecture' && e.title && !/課程資料夾/.test(e.title))
    .map((e) => e.title)
    .slice(0, 8);
  if (lectureTitles.length) {
    paragraphs.push(`課堂相關標題例子：${lectureTitles.join('；')}${list.filter((e) => e.type === 'lecture').length > 8 ? '…' : ''}。`);
  }

  const own = list.filter((e) => e.type === 'ownWork').map((e) => e.title);
  if (own.length) {
    paragraphs.push(`自己嘅作業／專題檔：${own.join('；')}。`);
  }

  paragraphs.push('摘要只根據 App 入面已有標題、標籤、Theory 同檔案路徑整理；未能讀取 PDF 正文／官方教學大綱全文，所以唔會宣稱完整課程大綱內容。');

  return {
    label,
    evidenceNote: '基於標題／資料夾／標籤／Theory 字段',
    paragraphs,
    themes,
    theories: [...theories],
    counts,
  };
}

/**
 * Map Chinese theory labels to English when the course/material is English-taught.
 * Does not translate the other way.
 */
export function preferTheoryLanguage(theory, { courseLang = '', title = '' } = {}) {
  const t = norm(theory);
  if (!t) return t;
  const englishCourse = courseLang === 'en' || /\b(English|Discourse|Communication in English|Academic Studies|Journalism|Storytelling|Marketing|PR|Web Design)\b/i.test(title);
  const mapToEn = {
    系統功能語言學: 'Systemic Functional Linguistics',
    三純理功能: 'metafunctions',
    對比話語分析: 'contrastive discourse analysis',
    語碼混用: 'code-mixing',
    話語分析: 'discourse analysis',
    言語行為: 'speech act',
  };
  if (englishCourse && mapToEn[t]) return mapToEn[t];
  return t;
}

export function normalizeEntryCourseFields(entry) {
  const e = { ...entry };
  const id = resolveCourseId(e);
  const cat = catalogueById(id);
  if (id && !id.startsWith('OTHER:')) {
    e.courseId = id;
    e.courseCode = cat?.code || e.courseCode || '';
    e.courseName = cat?.name || e.courseName || '';
    e.course = e.courseCode ? `${e.courseCode} ${e.courseName}`.trim() : (e.courseName || e.course);
  }
  const lang = cat?.lang || '';
  if (Array.isArray(e.theories)) {
    e.theories = [...new Set(e.theories.map((t) => preferTheoryLanguage(t, { courseLang: lang, title: e.title || '' })))];
  }
  return e;
}
