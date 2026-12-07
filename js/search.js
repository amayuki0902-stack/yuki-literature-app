/**
 * Search & filter for 論文小記 entries
 */

function norm(s) {
  return (s ?? '').toString().toLowerCase().normalize('NFKC');
}

function authorText(authors) {
  return (authors || [])
    .map((a) => {
      if (typeof a === 'string') return a;
      return [a.literal, a.family, a.given].filter(Boolean).join(' ');
    })
    .join(' ');
}

export function entryMatchesQuery(entry, query) {
  const q = norm(query);
  if (!q) return true;
  const hay = [
    entry.title,
    authorText(entry.authors),
    entry.instructor,
    entry.personalAbstract,
    entry.notes,
    entry.journal,
    entry.bookTitle,
    entry.publisher,
    entry.doi,
    entry.url,
    entry.course,
    entry.workType,
    entry.siteName,
    entry.institution,
    ...(entry.tags || []),
    ...(entry.theories || []),
  ]
    .map(norm)
    .join('\n');
  // Support multi-word AND
  return q.split(/\s+/).filter(Boolean).every((token) => hay.includes(token));
}

export function filterEntries(entries, filters = {}) {
  const {
    query = '',
    type = '',
    status = '',
    tag = '',
    theory = '',
  } = filters;

  return entries.filter((e) => {
    if (type && e.type !== type) return false;
    if (status && e.status !== status) return false;
    if (tag && !(e.tags || []).includes(tag)) return false;
    if (theory && !(e.theories || []).includes(theory)) return false;
    if (!entryMatchesQuery(e, query)) return false;
    return true;
  });
}

export function sortEntries(entries, sort = 'updated') {
  const list = [...entries];
  if (sort === 'title') {
    return list.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'zh-Hant'));
  }
  if (sort === 'year') {
    return list.sort((a, b) => String(b.year || '').localeCompare(String(a.year || '')));
  }
  if (sort === 'status') {
    const order = { 準備引用: 0, 閱讀中: 1, 已讀: 2, 未讀: 3 };
    return list.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
  }
  // updatedAt desc
  return list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}
