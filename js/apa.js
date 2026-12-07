/**
 * APA 7th edition reference formatting for 論文ノート♡
 * Handles journal articles, books, chapters, webpages, lecture notes, student work.
 */

function trim(s) {
  return (s ?? '').toString().trim();
}

function hasCJK(s) {
  return /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(s || '');
}

/** Format one author for APA reference list. */
export function formatAuthor(author) {
  if (!author) return '';
  if (typeof author === 'string') {
    const t = trim(author);
    if (!t) return '';
    // If user typed "Family, Given" already
    if (t.includes(',')) return t.replace(/\s+/g, ' ');
    if (hasCJK(t) && !/\s/.test(t)) {
      // Single Chinese name token — keep as-is (APA often keeps Chinese characters)
      return t;
    }
    const parts = t.split(/\s+/);
    if (parts.length === 1) return parts[0];
    const family = parts[parts.length - 1];
    const given = parts.slice(0, -1);
    const initials = given.map((g) => g[0].toUpperCase() + '.').join(' ');
    return `${family}, ${initials}`;
  }
  const family = trim(author.family);
  const given = trim(author.given);
  const literal = trim(author.literal);
  if (literal) return literal;
  if (!family && !given) return '';
  if (!given) return family;
  if (!family) return given;
  if (hasCJK(family) || hasCJK(given)) {
    // Chinese-style: FamilyGiven without comma is common in Chinese refs;
    // APA still prefers Family, Given — use Family, Given for consistency
    return `${family}, ${given}`;
  }
  // Western: Family, G. I.
  const initials = given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((g) => g[0].toUpperCase() + '.')
    .join(' ');
  return `${family}, ${initials}`;
}

/** Join authors with APA rules (& before last; et al. not used in ref list for ≤20). */
export function formatAuthorList(authors) {
  const list = (authors || []).map(formatAuthor).filter(Boolean);
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]}, & ${list[1]}`;
  if (list.length <= 20) {
    return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
  }
  // 21+: first 19, …, last
  return `${list.slice(0, 19).join(', ')}, ... ${list[list.length - 1]}`;
}

function italic(s) {
  return s ? `<em>${escapeHtml(s)}</em>` : '';
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function plainFromHtml(html) {
  return html
    .replace(/<\/?em>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
}

function yearPart(entry) {
  const y = trim(entry.year);
  if (y) return `(${y}).`;
  // lecture date / work date fallback
  const d = trim(entry.lectureDate || entry.workDate);
  if (d) {
    // Prefer year from ISO-ish date
    const m = d.match(/^(\d{4})/);
    if (m) return `(${m[1]}).`;
    return `(${d}).`;
  }
  return '(n.d.).';
}

function doiOrUrl(entry) {
  const doi = trim(entry.doi);
  const url = trim(entry.url);
  if (doi) {
    const clean = doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
    return `https://doi.org/${clean}`;
  }
  if (url) return url;
  return '';
}

function sentenceCaseTitle(title) {
  // Keep user's title mostly as-is (they may have Chinese or already correct casing)
  return trim(title);
}

/**
 * Build APA 7th reference. Returns { html, text }.
 */
export function formatApa(entry) {
  if (!entry) return { html: '', text: '' };
  const type = entry.type;
  const subtype = entry.subtype || '';

  let html = '';

  if (type === 'lecture') {
    html = formatLecture(entry);
  } else if (type === 'ownWork') {
    html = formatOwnWork(entry);
  } else if (type === 'reading') {
    switch (subtype) {
      case 'book':
        html = formatBook(entry);
        break;
      case 'bookChapter':
        html = formatChapter(entry);
        break;
      case 'webpage':
        html = formatWebpage(entry);
        break;
      case 'thesis':
        html = formatThesis(entry);
        break;
      case 'journalArticle':
      default:
        html = formatJournal(entry);
        break;
    }
  } else {
    html = formatJournal(entry);
  }

  return { html, text: plainFromHtml(html) };
}

function authorsYear(entry) {
  const a = formatAuthorList(entry.authors);
  const y = yearPart(entry);
  if (a) return `${escapeHtml(a)} ${y}`;
  return y;
}

function formatJournal(entry) {
  const parts = [];
  parts.push(authorsYear(entry));
  const title = sentenceCaseTitle(entry.title);
  if (title) parts.push(`${escapeHtml(title)}.`);
  const journal = trim(entry.journal);
  const vol = trim(entry.volume);
  const issue = trim(entry.issue);
  const pages = trim(entry.pages);
  let source = '';
  if (journal) {
    source = italic(journal);
    if (vol) {
      source += `, ${italic(vol)}`;
      if (issue) source += `(${escapeHtml(issue)})`;
    }
    if (pages) source += `, ${escapeHtml(pages)}`;
    source += '.';
  }
  if (source) parts.push(source);
  const link = doiOrUrl(entry);
  if (link) parts.push(escapeHtml(link));
  return parts.filter(Boolean).join(' ');
}

function formatBook(entry) {
  const parts = [];
  parts.push(authorsYear(entry));
  const title = sentenceCaseTitle(entry.title);
  if (title) parts.push(`${italic(title)}.`);
  const pub = trim(entry.publisher);
  if (pub) parts.push(`${escapeHtml(pub)}.`);
  const link = doiOrUrl(entry);
  if (link) parts.push(escapeHtml(link));
  return parts.filter(Boolean).join(' ');
}

function formatEditorInClause(editor) {
  if (!editor) return '';
  if (typeof editor === 'string') return trim(editor);
  const literal = trim(editor.literal);
  if (literal) return literal;
  const family = trim(editor.family);
  const given = trim(editor.given);
  if (!family && !given) return '';
  if (!given) return family;
  if (hasCJK(family) || hasCJK(given)) return `${given} ${family}`.trim();
  const initials = given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((g) => g[0].toUpperCase() + '.')
    .join(' ');
  return `${initials} ${family}`;
}

function formatEditorsInClause(editors) {
  const list = (editors || []).map(formatEditorInClause).filter(Boolean);
  if (list.length === 0) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]} & ${list[1]}`;
  return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
}

function formatChapter(entry) {
  const parts = [];
  parts.push(authorsYear(entry));
  const title = sentenceCaseTitle(entry.title);
  if (title) parts.push(`${escapeHtml(title)}.`);
  const editors = formatEditorsInClause(entry.editors || []);
  const bookTitle = trim(entry.bookTitle);
  const pages = trim(entry.pages);
  let inPart = 'In ';
  if (editors) {
    const edLabel = (entry.editors || []).length > 1 ? 'Eds.' : 'Ed.';
    inPart += `${escapeHtml(editors)} (${edLabel}), `;
  }
  if (bookTitle) inPart += italic(bookTitle);
  if (pages) inPart += ` (pp. ${escapeHtml(pages)})`;
  inPart += '.';
  parts.push(inPart);
  const pub = trim(entry.publisher);
  if (pub) parts.push(`${escapeHtml(pub)}.`);
  const link = doiOrUrl(entry);
  if (link) parts.push(escapeHtml(link));
  return parts.filter(Boolean).join(' ');
}

function formatWebpage(entry) {
  const parts = [];
  parts.push(authorsYear(entry));
  const title = sentenceCaseTitle(entry.title);
  if (title) parts.push(`${italic(title)}.`);
  const site = trim(entry.siteName || entry.publisher);
  if (site) parts.push(`${escapeHtml(site)}.`);
  const link = doiOrUrl(entry);
  if (link) parts.push(escapeHtml(link));
  return parts.filter(Boolean).join(' ');
}

function formatThesis(entry) {
  const parts = [];
  parts.push(authorsYear(entry));
  const title = sentenceCaseTitle(entry.title);
  const kind = trim(entry.thesisType) || 'Thesis';
  if (title) parts.push(`${italic(title)} [${escapeHtml(kind)}].`);
  const uni = trim(entry.publisher || entry.institution);
  if (uni) parts.push(`${escapeHtml(uni)}.`);
  const link = doiOrUrl(entry);
  if (link) parts.push(escapeHtml(link));
  return parts.filter(Boolean).join(' ');
}

function formatLecture(entry) {
  const parts = [];
  // Prefer instructor as author
  const authors = entry.authors?.length
    ? entry.authors
    : trim(entry.instructor)
      ? [{ literal: trim(entry.instructor) }]
      : [];
  const a = formatAuthorList(authors);
  const y = yearPart(entry);
  parts.push(a ? `${escapeHtml(a)} ${y}` : y);
  const title = sentenceCaseTitle(entry.title);
  if (title) parts.push(`${italic(title)} [Lecture notes].`);
  else parts.push('[Lecture notes].');
  const course = trim(entry.course);
  const inst = trim(entry.institution);
  const where = [course, inst].filter(Boolean).join(', ');
  if (where) parts.push(`${escapeHtml(where)}.`);
  const link = doiOrUrl(entry);
  if (link) parts.push(escapeHtml(link));
  return parts.filter(Boolean).join(' ');
}

function formatOwnWork(entry) {
  const parts = [];
  parts.push(authorsYear(entry));
  const title = sentenceCaseTitle(entry.title);
  const workType = trim(entry.workType) || 'Unpublished manuscript';
  if (title) parts.push(`${italic(title)} [${escapeHtml(workType)}].`);
  else parts.push(`[${escapeHtml(workType)}].`);
  const course = trim(entry.course);
  const inst = trim(entry.institution);
  const where = [course, inst].filter(Boolean).join(', ');
  if (where) parts.push(`${escapeHtml(where)}.`);
  return parts.filter(Boolean).join(' ');
}

/** Sort entries alphabetically by first author for a reference list. */
export function sortForReferenceList(entries) {
  return [...entries].sort((a, b) => {
    const aa = formatAuthorList(a.authors) || trim(a.title) || '';
    const bb = formatAuthorList(b.authors) || trim(b.title) || '';
    return aa.localeCompare(bb, 'zh-Hant');
  });
}

export function formatReferenceList(entries) {
  const sorted = sortForReferenceList(entries);
  const items = sorted.map((e) => formatApa(e));
  return {
    html: items.map((i) => i.html).join('<br><br>'),
    text: items.map((i) => i.text).join('\n\n'),
  };
}
