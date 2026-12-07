import {
  getAllEntries, saveEntry, deleteEntry, collectFacets,
  exportBackup, importBackup, uid,
} from './db.js';
import { formatApa, formatReferenceList } from './apa.js';
import { filterEntries, sortEntries } from './search.js';
import {
  supportsFileSystemAccess, pickLocalFileAsHandle, storeFileCopy,
  makeUrlAttachment, openAttachment, removeAttachmentStorage,
  isPdf, isImage, formatBytes,
} from './attachments.js';
import {
  COURSE_CATALOGUE, listCourses, summarizeCourse, courseLabel,
  resolveCourseId, normalizeEntryCourseFields, catalogueById,
} from './courses.js';

const STATUS_LIST = ['未讀', '閱讀中', '已讀', '準備引用'];
const TYPE_LABEL = {
  reading: '論文／書',
  lecture: '課堂筆記',
  ownWork: '自己嘅作業',
};
const SUBTYPE_LABEL = {
  journalArticle: '期刊',
  book: '書',
  bookChapter: '章節',
  thesis: '學位論文',
  webpage: '網頁',
};

let entries = [];
let filters = { query: '', type: '', status: '', tag: '', theory: '', courseId: '' };
let sortBy = 'updated';
let selectMode = false;
let selectedIds = new Set();
let editing = null; // working copy while modal open
let pendingImport = null;
let viewerRevoke = null;
let mainView = 'records'; // records | courses
let activeCourseId = '';

const $ = (id) => document.getElementById(id);

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

async function refresh() {
  entries = await getAllEntries();
  populateCourseSelects();
  renderFacets();
  renderList();
  renderCoursesView();
}

function populateCourseSelects() {
  const courses = listCourses(entries);
  const filterSel = $('filterCourse');
  const formSel = $('f_courseSelect');
  const curFilter = (filterSel && filterSel.value) || filters.courseId || '';
  const curForm = (formSel && formSel.value) || '';
  if (filterSel) {
    filterSel.innerHTML = '<option value="">全部科目</option>' +
      courses.map((c) => {
        const label = (c.code ? c.code + ' · ' : '') + c.name + '（' + c.count + '）';
        return '<option value="' + c.id + '">' + escapeHtml(label) + '</option>';
      }).join('');
    filterSel.value = curFilter;
  }
  if (formSel) {
    formSel.innerHTML = '<option value="">（未分類）</option>' +
      COURSE_CATALOGUE.map((c) => {
        const label = (c.code ? c.code + ' · ' : '') + c.name;
        return '<option value="' + c.id + '">' + escapeHtml(label) + '</option>';
      }).join('');
    if (curForm) formSel.value = curForm;
  }
}

function visibleEntries() {
  return sortEntries(filterEntries(entries, filters), sortBy);
}

async function renderFacets() {
  const { tags, theories } = await collectFacets();
  const tagEl = $('tagFacets');
  const theoryEl = $('theoryFacets');
  tagEl.innerHTML = tags.length
    ? tags.map((t) => `<button type="button" class="chip ${filters.tag === t ? 'active' : ''}" data-tag="${escapeAttr(t)}">${escapeHtml(t)}</button>`).join('')
    : '<span style="color:var(--muted);font-size:0.85rem">未有標籤</span>';
  theoryEl.innerHTML = theories.length
    ? theories.map((t) => `<button type="button" class="chip ${filters.theory === t ? 'active' : ''}" data-theory="${escapeAttr(t)}">${escapeHtml(t)}</button>`).join('')
    : '<span style="color:var(--muted);font-size:0.85rem">未有 Theory</span>';
}

function renderList() {
  const list = visibleEntries();
  $('resultCount').textContent = `顯示 ${list.length}／${entries.length} 筆`;
  const root = $('entryList');
  const empty = $('emptyState');
  if (!list.length) {
    root.innerHTML = '';
    empty.classList.toggle('hidden', entries.length > 0 && (filters.query || filters.type || filters.status || filters.tag || filters.theory || filters.courseId));
    if (entries.length && list.length === 0) {
      empty.classList.remove('hidden');
      empty.innerHTML = '<p><strong>冇符合條件嘅紀錄</strong></p><p>試下清除篩選或換關鍵字。</p>';
    } else if (!entries.length) {
      empty.classList.remove('hidden');
      empty.innerHTML = '<p><strong>仲未有紀錄</strong></p><p>撳右上角「＋ 新增」加入論文、課堂筆記或自己嘅作業。</p>';
    }
    return;
  }
  empty.classList.add('hidden');
  root.innerHTML = list.map((e) => {
    const authors = (e.authors || []).map((a) => a.literal || [a.family, a.given].filter(Boolean).join(' ') || a).filter(Boolean).join(', ');
    const tags = (e.tags || []).slice(0, 4).map((t) => `<span class="badge">${escapeHtml(t)}</span>`).join(' ');
    const checked = selectedIds.has(e.id);
    return `
      <article class="entry-card ${checked ? 'selected' : ''}" data-id="${e.id}" tabindex="0">
        <div class="entry-top">
          <div>
            ${selectMode ? `<label class="check-inline" onclick="event.stopPropagation()"><input type="checkbox" data-select="${e.id}" ${checked ? 'checked' : ''}/></label>` : ''}
            <h3 class="entry-title">${escapeHtml(e.title || '（無標題）')}</h3>
            <div class="entry-meta">
              ${escapeHtml(authors || '（無作者）')}${e.year ? ` · ${escapeHtml(String(e.year))}` : ''}${resolveCourseId(e) ? ` · ${escapeHtml(courseLabel(e))}` : ''}
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">
            <span class="badge type">${escapeHtml(TYPE_LABEL[e.type] || e.type)}${e.subtype ? ' · ' + escapeHtml(SUBTYPE_LABEL[e.subtype] || e.subtype) : ''}</span>
            <span class="badge status-${escapeAttr(e.status || '未讀')}">${escapeHtml(e.status || '未讀')}</span>
          </div>
        </div>
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:4px">${tags}</div>
        ${(e.theories || []).length ? `<div class="entry-meta" style="margin-top:6px">Theory：${escapeHtml((e.theories || []).join(' · '))}</div>` : ''}
        ${(e.attachments || []).length ? `<div class="entry-meta">📎 ${e.attachments.length} 個附件</div>` : ''}
      </article>`;
  }).join('');
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

function openEdit(entry) {
  editing = entry
    ? JSON.parse(JSON.stringify(entry))
    : {
        id: '',
        type: 'reading',
        subtype: 'journalArticle',
        title: '',
        authors: [{ family: '', given: '' }],
        year: '',
        status: '未讀',
        tags: [],
        theories: [],
        attachments: [],
        personalAbstract: '',
        notes: '',
      };
  $('editTitle').textContent = entry ? '編輯紀錄' : '新增紀錄';
  $('btnDeleteEntry').classList.toggle('hidden', !entry);
  fillForm(editing);
  $('editModal').classList.remove('hidden');
  updateApaPreview();
}

function closeEdit() {
  $('editModal').classList.add('hidden');
  editing = null;
}

function fillForm(e) {
  $('f_id').value = e.id || '';
  $('f_type').value = e.type || 'reading';
  $('f_subtype').value = e.subtype || 'journalArticle';
  $('f_title').value = e.title || '';
  if ($('f_courseSelect')) {
    populateCourseSelects();
    $('f_courseSelect').value = resolveCourseId(e) || '';
  }
  $('f_year').value = e.year || '';
  $('f_status').value = e.status || '未讀';
  $('f_journal').value = e.journal || '';
  $('f_volume').value = e.volume || '';
  $('f_issue').value = e.issue || '';
  $('f_pages').value = e.pages || '';
  $('f_bookTitle').value = e.bookTitle || '';
  $('f_editors').value = (e.editors || []).map((ed) => ed.literal || [ed.family, ed.given].filter(Boolean).join(', ') || '').filter(Boolean).join('；');
  $('f_publisher').value = e.publisher || '';
  $('f_siteName').value = e.siteName || '';
  $('f_thesisType').value = e.thesisType || '';
  $('f_doi').value = e.doi || '';
  $('f_url').value = e.url || '';
  $('f_course_l').value = e.course || '';
  $('f_lectureDate').value = e.lectureDate || '';
  $('f_instructor').value = e.instructor || '';
  $('f_institution_l').value = e.institution || '';
  $('f_course_o').value = e.course || '';
  $('f_workDate').value = e.workDate || '';
  $('f_workType').value = e.workType || '';
  $('f_institution_o').value = e.institution || '';
  $('f_abstract').value = e.personalAbstract || '';
  $('f_notes').value = e.notes || '';
  renderAuthorLines(e.authors || [{ family: '', given: '' }]);
  renderChipEditor('f_tags', e.tags || [], 'tag');
  renderChipEditor('f_theories', e.theories || [], 'theory');
  renderAttachmentEditor();
  toggleTypeFields();
}

function renderAuthorLines(authors) {
  const root = $('authorLines');
  root.innerHTML = '';
  (authors.length ? authors : [{ family: '', given: '' }]).forEach((a, i) => {
    const row = document.createElement('div');
    row.className = 'author-line';
    row.innerHTML = `
      <input data-ai="${i}" data-field="family" placeholder="姓／Family／全名" value="${escapeAttr(a.family || a.literal || '')}" />
      <input data-ai="${i}" data-field="given" placeholder="名／Given（可留空）" value="${escapeAttr(a.given || '')}" />
      <button type="button" class="btn btn-sm" data-remove-author="${i}">刪</button>`;
    root.appendChild(row);
  });
}

function readAuthorsFromForm() {
  const rows = [...$('authorLines').querySelectorAll('.author-line')];
  return rows.map((row) => {
    const family = row.querySelector('[data-field="family"]').value.trim();
    const given = row.querySelector('[data-field="given"]').value.trim();
    if (!family && !given) return null;
    // If only family filled and looks like full Chinese name, store as literal
    if (family && !given) return { family, given: '', literal: family };
    return { family, given };
  }).filter(Boolean);
}

function renderChipEditor(containerId, items, kind) {
  const el = $(containerId);
  el.innerHTML = items.map((t, i) =>
    `<button type="button" class="chip" data-remove-${kind}="${i}">${escapeHtml(t)}<span class="x">×</span></button>`
  ).join('');
}

function renderAttachmentEditor() {
  const el = $('f_attachments');
  const list = editing?.attachments || [];
  if (!list.length) {
    el.innerHTML = '<span style="color:var(--muted);font-size:0.88rem">未有附件</span>';
    return;
  }
  el.innerHTML = list.map((a, i) => {
    const kindLabel = a.kind === 'fsHandle' ? '本機連結'
      : a.kind === 'idbCopy' ? '裝置內副本'
      : a.kind === 'url' ? '外部連結'
      : a.kind === 'brokenFs' ? '連結已失效'
      : a.kind;
    return `<div class="att-item">
      <div class="info">
        <strong>${escapeHtml(a.name || '檔案')}</strong>
        <small>${escapeHtml(kindLabel)}${a.size ? ' · ' + formatBytes(a.size) : ''}${a.onDeviceOnly ? ' · 只存呢部裝置' : ''}</small>
      </div>
      <button type="button" class="btn btn-sm" data-view-att="${i}">睇</button>
      <button type="button" class="btn btn-sm btn-danger" data-del-att="${i}">移除</button>
    </div>`;
  }).join('');
}

function toggleTypeFields() {
  const type = $('f_type').value;
  const subtype = $('f_subtype').value;
  $('fields_reading').classList.toggle('hidden', type !== 'reading');
  $('fields_lecture').classList.toggle('hidden', type !== 'lecture');
  $('fields_own').classList.toggle('hidden', type !== 'ownWork');
  $('wrap_subtype').classList.toggle('hidden', type !== 'reading');

  const showJournal = type === 'reading' && subtype === 'journalArticle';
  const showBook = type === 'reading' && (subtype === 'book' || subtype === 'bookChapter');
  const showChapter = type === 'reading' && subtype === 'bookChapter';
  const showWeb = type === 'reading' && subtype === 'webpage';
  const showThesis = type === 'reading' && subtype === 'thesis';

  $('wrap_journal').classList.toggle('hidden', !showJournal);
  $('wrap_vol').classList.toggle('hidden', !showJournal);
  $('wrap_pages').classList.toggle('hidden', !(showJournal || showChapter));
  $('wrap_bookTitle').classList.toggle('hidden', !showChapter);
  $('wrap_editors').classList.toggle('hidden', !showChapter);
  $('wrap_publisher').classList.toggle('hidden', !(showBook || showThesis || subtype === 'book'));
  $('wrap_siteName').classList.toggle('hidden', !showWeb);
  $('wrap_thesisType').classList.toggle('hidden', !showThesis);

  // FS button availability hint
  $('btnPickFs').disabled = !supportsFileSystemAccess();
  $('btnPickFs').title = supportsFileSystemAccess()
    ? '用 File System Access 連結本機檔案（唔複製）'
    : '呢個瀏覽器唔支援；請用「加入裝置內副本」';
}

function readFormIntoEditing() {
  if (!editing) return;
  editing.type = $('f_type').value;
  editing.subtype = editing.type === 'reading' ? $('f_subtype').value : '';
  editing.title = $('f_title').value.trim();
  const selectedCourseId = ($('f_courseSelect') && $('f_courseSelect').value) || '';
  if (selectedCourseId) {
    const cat = catalogueById(selectedCourseId);
    editing.courseId = selectedCourseId;
    editing.courseCode = (cat && cat.code) || '';
    editing.courseName = (cat && cat.name) || '';
    editing.course = editing.courseCode ? (editing.courseCode + ' ' + editing.courseName).trim() : editing.courseName;
  } else if (!$('f_courseSelect')) {
    // keep existing
  } else {
    editing.courseId = '';
    editing.courseCode = '';
    editing.courseName = '';
  }
  editing.authors = readAuthorsFromForm();
  editing.year = $('f_year').value.trim();
  editing.status = $('f_status').value;
  editing.journal = $('f_journal').value.trim();
  editing.volume = $('f_volume').value.trim();
  editing.issue = $('f_issue').value.trim();
  editing.pages = $('f_pages').value.trim();
  editing.bookTitle = $('f_bookTitle').value.trim();
  editing.editors = $('f_editors').value.split(/[;；]/).map((s) => s.trim()).filter(Boolean).map((s) => {
    if (s.includes(',')) {
      const [family, ...rest] = s.split(',');
      return { family: family.trim(), given: rest.join(',').trim() };
    }
    return { literal: s };
  });
  editing.publisher = $('f_publisher').value.trim();
  editing.siteName = $('f_siteName').value.trim();
  editing.thesisType = $('f_thesisType').value.trim();
  editing.doi = $('f_doi').value.trim();
  editing.url = $('f_url').value.trim();
  editing.personalAbstract = $('f_abstract').value;
  editing.notes = $('f_notes').value;
  if (editing.type === 'lecture') {
    const typedCourse = $('f_course_l').value.trim();
    if (typedCourse && !editing.courseId) editing.course = typedCourse;
    else if (typedCourse && editing.courseId) {
      // keep courseId as source of truth; mirror label into lecture field if empty display needed
      $('f_course_l').value = editing.course || typedCourse;
    } else if (!editing.courseId) {
      editing.course = typedCourse;
    }
    editing.lectureDate = $('f_lectureDate').value;
    editing.instructor = $('f_instructor').value.trim();
    editing.institution = $('f_institution_l').value.trim();
    if (!editing.authors.length && editing.instructor) {
      editing.authors = [{ literal: editing.instructor }];
    }
  } else if (editing.type === 'ownWork') {
    const typedCourse = $('f_course_o').value.trim();
    if (typedCourse && !editing.courseId) editing.course = typedCourse;
    else if (!editing.courseId) editing.course = typedCourse;
    editing.workDate = $('f_workDate').value;
    editing.workType = $('f_workType').value.trim();
    editing.institution = $('f_institution_o').value.trim();
  }
}

function updateApaPreview() {
  readFormIntoEditing();
  const { html, text } = formatApa(editing || {});
  $('apaPreview').innerHTML = html || '<span style="color:var(--muted)">填資料後會顯示 APA 7th</span>';
  $('apaPreview').dataset.text = text || '';
}

async function saveForm(ev) {
  ev.preventDefault();
  readFormIntoEditing();
  if (!editing.title) {
    toast('請填標題');
    return;
  }
  const saved = await saveEntry(normalizeEntryCourseFields(editing));
  toast('已儲存');
  closeEdit();
  await refresh();
  // briefly highlight? skip
  return saved;
}

async function viewAttachment(att) {
  try {
    const opened = await openAttachment(att);
    if (viewerRevoke) viewerRevoke();
    viewerRevoke = opened.revoke;
    $('viewerTitle').textContent = opened.name || att.name || '附件';
    $('viewerNote').textContent = opened.sourceLabel + (opened.external ? '（會開啟外部頁面）' : '');
    $('btnOpenExternal').onclick = () => window.open(opened.url, '_blank', 'noopener');

    const frame = $('viewerFrame');
    const imgWrap = $('viewerImg');
    frame.classList.add('hidden');
    imgWrap.classList.add('hidden');

    if (opened.external) {
      window.open(opened.url, '_blank', 'noopener');
      opened.revoke();
      viewerRevoke = null;
      toast('已用新分頁開啟連結');
      return;
    }

    if (isImage(att, opened.mime)) {
      imgWrap.classList.remove('hidden');
      imgWrap.querySelector('img').src = opened.url;
    } else {
      // PDF and others via iframe blob URL — works on iOS Safari for PDFs
      frame.classList.remove('hidden');
      frame.src = opened.url;
    }
    $('viewer').classList.remove('hidden');
  } catch (err) {
    toast(err.message || '無法開啟附件');
  }
}

function closeViewer() {
  $('viewer').classList.add('hidden');
  $('viewerFrame').src = 'about:blank';
  $('viewerImg').querySelector('img').src = '';
  if (viewerRevoke) {
    viewerRevoke();
    viewerRevoke = null;
  }
}


function setMainView(view) {
  mainView = view;
  $('tabRecords').classList.toggle('active', view === 'records');
  $('tabCourses').classList.toggle('active', view === 'courses');
  $('recordsView').classList.toggle('hidden', view !== 'records');
  $('coursesView').classList.toggle('hidden', view !== 'courses');
  if (view === 'courses') renderCoursesView();
}

function renderCoursesView() {
  if (mainView !== 'courses') return;
  if (!activeCourseId) {
    $('courseListPanel').classList.remove('hidden');
    $('courseDetailPanel').classList.add('hidden');
    $('courseDetailBar').classList.add('hidden');
    const courses = listCourses(entries);
    const root = $('courseList');
    if (!courses.length) {
      root.innerHTML = '<div class="empty"><p><strong>仲未有可分類科目</strong></p><p>匯入 LDM 備份或新增紀錄時揀好科目。</p></div>';
      return;
    }
    root.innerHTML = courses.map((c) => {
      return '<button type="button" class="course-card" data-course-id="' + escapeAttr(c.id) + '">' +
        '<p class="course-name">' + escapeHtml((c.code ? c.code + ' · ' : '') + c.name) + '</p>' +
        '<div class="course-meta">' + escapeHtml(c.year || '') + (c.year ? ' · ' : '') + c.count +
        ' 筆 · 筆記 ' + c.types.lecture + ' · 閱讀 ' + c.types.reading + ' · 作業 ' + c.types.ownWork + '</div></button>';
    }).join('');
    return;
  }

  $('courseListPanel').classList.add('hidden');
  $('courseDetailPanel').classList.remove('hidden');
  $('courseDetailBar').classList.remove('hidden');
  const summary = summarizeCourse(entries, activeCourseId);
  $('courseDetailTitle').textContent = summary.label;
  $('courseSummary').innerHTML = '<h3>' + escapeHtml(summary.label) + '</h3>' +
    '<p class="evidence">' + escapeHtml(summary.evidenceNote || '') + '</p>' +
    summary.paragraphs.map((p) => '<p>' + escapeHtml(p) + '</p>').join('');
  const list = sortEntries(filterEntries(entries, Object.assign({}, filters, { courseId: activeCourseId })), sortBy);
  $('courseResultCount').textContent = '呢科顯示 ' + list.length + ' 筆';
  const root = $('courseEntryList');
  if (!list.length) {
    root.innerHTML = '<div class="empty"><p>呢科暫時冇符合篩選嘅紀錄。</p></div>';
    return;
  }
  root.innerHTML = list.map((e) => {
    const authors = (e.authors || []).map((a) => a.literal || [a.family, a.given].filter(Boolean).join(' ') || a).filter(Boolean).join(', ');
    const tags = (e.tags || []).slice(0, 4).map((t) => '<span class="badge">' + escapeHtml(t) + '</span>').join(' ');
    return '<article class="entry-card" data-id="' + e.id + '" tabindex="0">' +
      '<div class="entry-top"><div>' +
      '<h3 class="entry-title">' + escapeHtml(e.title || '（無標題）') + '</h3>' +
      '<div class="entry-meta">' + escapeHtml(authors || '（無作者）') + (e.year ? ' · ' + escapeHtml(String(e.year)) : '') + '</div></div>' +
      '<div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">' +
      '<span class="badge type">' + escapeHtml(TYPE_LABEL[e.type] || e.type) + '</span>' +
      '<span class="badge status-' + escapeAttr(e.status || '未讀') + '">' + escapeHtml(e.status || '未讀') + '</span>' +
      '</div></div>' +
      '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:4px">' + tags + '</div>' +
      ((e.theories || []).length ? '<div class="entry-meta" style="margin-top:6px">Theory：' + escapeHtml((e.theories || []).join(' · ')) + '</div>' : '') +
      '</article>';
  }).join('');
}

function helpHtml() {
  return `
    <p>「論文ノート♡」係本地優先小工具：紀錄、筆記、Theory、標籤、APA 7th 引用同附件預覽，全部留喺你部裝置。</p>
    <h3>點樣開啟</h3>
    <p>用瀏覽器打開呢個網址（iPhone 同電腦都可以）：<a href="https://amayuki0902-stack.github.io/yuki-literature-app/">https://amayuki0902-stack.github.io/yuki-literature-app/</a></p>
    <p>iPhone 可用 Safari 打開後，分享 →「加入主畫面」。公開網站只係空白 App 殼；你嘅筆記、PDF 同備份只存在呢部裝置嘅瀏覽器，唔會上載到 GitHub。</p>
    <p>清 Safari 網站資料之前，請先「匯出備份」。iPhone 同電腦之間用匯出／匯入（AirDrop 或 iCloud）同步。</p>
    <h3>分科目</h3>
    <p>撳「分科目」可以睇晒科目清單；再撳一個科目，就會顯示科目摘要（只根據標題、標籤、Theory 等已有資料）同該科全部材料。</p>
    <h3>Theory 語言</h3>
    <p>如果個 Theory 係用英文學嘅，請保持英文用詞（例如 discourse analysis、speech act、Systemic Functional Linguistics）。App 唔會自動翻譯 Theory。中文課學嘅概念可以繼續用中文。</p>
    <h3>新增／編輯</h3>
    <p>撳「＋ 新增」，揀類型同科目，填標題、作者、年份、摘要、Theory、標籤、狀態同筆記。儲存後可隨時再撳卡片編輯。</p>
    <h3>附件會唔會爆 server？</h3>
    <p><strong>唔會。</strong>呢個 App 冇把 PDF 或筆記上載到任何伺服器或 GitHub。電腦 Chrome／Edge 可用「連結本機檔案」（File System Access），檔案留喺硬碟；iPhone Safari 同其他瀏覽器會將你揀嘅檔<strong>複製一份到呢部裝置嘅 IndexedDB</strong>，只方便喺 App 內睇，仍然唔經伺服器。</p>
    <h3>APA 7th</h3>
    <p>編輯畫面有即時預覽；可一鍵複製。列表開啟「多選引用」可一次複製多筆參考書目。格式跟 APA 7th（期刊、書、章節、網頁、課堂筆記、未出版作業）。</p>
    <h3>匯出／匯入（裝置之間搬資料）</h3>
    <ul>
      <li>匯出：下載 JSON；可選擇連裝置內附件副本一齊帶走。</li>
      <li>用 AirDrop／iCloud／Files 傳到另一部裝置。</li>
      <li>匯入：揀備份檔後選「合併」或「取代全部」（取代前會再確認）。</li>
      <li>本機檔案連結無法跨裝置轉移，匯入後請重新連結檔案。</li>
    </ul>
    <h3>點樣更新自己嘅資料</h3>
    <p>直接喺 App 入面改就得。建議重要階段先「匯出備份」一份。唔使改程式碼，亦唔使叫人代你改 JSON（除非你想手動編輯備份檔）。</p>
  `;
}

/* ---------- events ---------- */
function wire() {
  $('btnAdd').onclick = () => openEdit(null);
  $('btnCloseEdit').onclick = closeEdit;
  $('btnCancelEdit').onclick = closeEdit;
  $('editForm').onsubmit = saveForm;

  $('btnDeleteEntry').onclick = async () => {
    if (!editing?.id) return closeEdit();
    if (!confirm('確定刪除呢筆紀錄？附件副本都會一齊刪。')) return;
    await deleteEntry(editing.id);
    toast('已刪除');
    closeEdit();
    await refresh();
  };

  $('f_type').onchange = () => { toggleTypeFields(); updateApaPreview(); };
  $('f_subtype').onchange = () => { toggleTypeFields(); updateApaPreview(); };
  ['f_title', 'f_year', 'f_journal', 'f_volume', 'f_issue', 'f_pages', 'f_bookTitle', 'f_editors',
    'f_publisher', 'f_siteName', 'f_thesisType', 'f_doi', 'f_url', 'f_instructor',
    'f_course_l', 'f_lectureDate', 'f_institution_l', 'f_course_o', 'f_workDate',
    'f_workType', 'f_institution_o', 'f_status'].forEach((id) => {
    $(id).addEventListener('input', updateApaPreview);
    $(id).addEventListener('change', updateApaPreview);
  });

  $('btnAddAuthor').onclick = () => {
    readFormIntoEditing();
    editing.authors = [...(editing.authors || []), { family: '', given: '' }];
    renderAuthorLines(editing.authors);
  };
  $('authorLines').onclick = (ev) => {
    const btn = ev.target.closest('[data-remove-author]');
    if (!btn) return;
    readFormIntoEditing();
    const i = Number(btn.dataset.removeAuthor);
    editing.authors.splice(i, 1);
    if (!editing.authors.length) editing.authors = [{ family: '', given: '' }];
    renderAuthorLines(editing.authors);
    updateApaPreview();
  };
  $('authorLines').addEventListener('input', updateApaPreview);

  $('btnAddTag').onclick = () => {
    const v = $('f_tagInput').value.trim();
    if (!v) return;
    readFormIntoEditing();
    editing.tags = editing.tags || [];
    if (!editing.tags.includes(v)) editing.tags.push(v);
    $('f_tagInput').value = '';
    renderChipEditor('f_tags', editing.tags, 'tag');
  };
  $('btnAddTheory').onclick = () => {
    const v = $('f_theoryInput').value.trim();
    if (!v) return;
    readFormIntoEditing();
    editing.theories = editing.theories || [];
    if (!editing.theories.includes(v)) editing.theories.push(v);
    $('f_theoryInput').value = '';
    renderChipEditor('f_theories', editing.theories, 'theory');
  };
  $('f_tags').onclick = (ev) => {
    const btn = ev.target.closest('[data-remove-tag]');
    if (!btn) return;
    const i = Number(btn.dataset.removeTag);
    editing.tags.splice(i, 1);
    renderChipEditor('f_tags', editing.tags, 'tag');
  };
  $('f_theories').onclick = (ev) => {
    const btn = ev.target.closest('[data-remove-theory]');
    if (!btn) return;
    const i = Number(btn.dataset.removeTheory);
    editing.theories.splice(i, 1);
    renderChipEditor('f_theories', editing.theories, 'theory');
  };

  $('btnPickFs').onclick = async () => {
    try {
      const att = await pickLocalFileAsHandle();
      editing.attachments = editing.attachments || [];
      editing.attachments.push(att);
      renderAttachmentEditor();
      toast('已連結本機檔案');
    } catch (err) {
      if (err?.message === 'NO_FS_ACCESS') toast('呢個瀏覽器唔支援本機連結，請用裝置內副本');
      else if (err?.name !== 'AbortError') toast(err.message || '無法連結檔案');
    }
  };
  $('btnPickCopy').onclick = () => $('filePicker').click();
  $('filePicker').onchange = async () => {
    const file = $('filePicker').files?.[0];
    $('filePicker').value = '';
    if (!file) return;
    const att = await storeFileCopy(file);
    editing.attachments = editing.attachments || [];
    editing.attachments.push(att);
    renderAttachmentEditor();
    toast('已存裝置內副本');
  };
  $('btnAddUrlAtt').onclick = () => {
    const url = prompt('外部連結（Drive、圖書館、DOI 頁等）');
    if (!url) return;
    editing.attachments = editing.attachments || [];
    editing.attachments.push(makeUrlAttachment(url));
    renderAttachmentEditor();
  };
  $('f_attachments').onclick = async (ev) => {
    const view = ev.target.closest('[data-view-att]');
    const del = ev.target.closest('[data-del-att]');
    if (view) {
      const att = editing.attachments[Number(view.dataset.viewAtt)];
      await viewAttachment(att);
    }
    if (del) {
      const i = Number(del.dataset.delAtt);
      const att = editing.attachments[i];
      if (!confirm('移除呢個附件？')) return;
      await removeAttachmentStorage(att);
      editing.attachments.splice(i, 1);
      renderAttachmentEditor();
    }
  };

  $('btnCopyApa').onclick = async () => {
    updateApaPreview();
    const text = $('apaPreview').dataset.text || '';
    if (!text) return toast('未有可複製內容');
    await navigator.clipboard.writeText(text);
    toast('已複製 APA');
  };

  $('btnCloseViewer').onclick = closeViewer;

  // list
  $('entryList').onclick = (ev) => {
    const sel = ev.target.closest('[data-select]');
    if (sel) {
      const id = sel.dataset.select;
      if (sel.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      renderList();
      return;
    }
    const card = ev.target.closest('.entry-card');
    if (!card) return;
    const entry = entries.find((e) => e.id === card.dataset.id);
    if (entry) openEdit(entry);
  };

  $('searchInput').addEventListener('input', (e) => {
    filters.query = e.target.value;
    renderList();
    renderCoursesView();
  });
  $('filterType').onchange = (e) => { filters.type = e.target.value; renderList(); renderCoursesView(); };
  $('filterStatus').onchange = (e) => { filters.status = e.target.value; renderList(); renderCoursesView(); };
  if ($('filterCourse')) {
    $('filterCourse').onchange = (e) => {
      filters.courseId = e.target.value;
      renderList();
      if (e.target.value) {
        activeCourseId = e.target.value;
        setMainView('courses');
        renderCoursesView();
      }
    };
  }
  $('sortBy').onchange = (e) => { sortBy = e.target.value; renderList(); renderCoursesView(); };
  $('btnClearFilters').onclick = () => {
    filters = { query: '', type: '', status: '', tag: '', theory: '', courseId: '' };
    $('searchInput').value = '';
    $('filterType').value = '';
    $('filterStatus').value = '';
    if ($('filterCourse')) $('filterCourse').value = '';
    activeCourseId = '';
    renderFacets();
    renderList();
    renderCoursesView();
  };
  $('tabRecords').onclick = () => setMainView('records');
  $('tabCourses').onclick = () => { activeCourseId = ''; setMainView('courses'); };
  $('btnBackCourses').onclick = () => { activeCourseId = ''; renderCoursesView(); };
  $('courseList').onclick = (ev) => {
    const btn = ev.target.closest('[data-course-id]');
    if (!btn) return;
    activeCourseId = btn.dataset.courseId;
    filters.courseId = activeCourseId;
    if ($('filterCourse')) $('filterCourse').value = activeCourseId;
    renderCoursesView();
  };
  $('courseEntryList').onclick = (ev) => {
    const card = ev.target.closest('.entry-card');
    if (!card) return;
    const entry = entries.find((e) => e.id === card.dataset.id);
    if (entry) openEdit(entry);
  };
  $('tagFacets').onclick = (ev) => {
    const chip = ev.target.closest('[data-tag]');
    if (!chip) return;
    filters.tag = filters.tag === chip.dataset.tag ? '' : chip.dataset.tag;
    renderFacets();
    renderList();
    renderCoursesView();
  };
  $('theoryFacets').onclick = (ev) => {
    const chip = ev.target.closest('[data-theory]');
    if (!chip) return;
    filters.theory = filters.theory === chip.dataset.theory ? '' : chip.dataset.theory;
    renderFacets();
    renderList();
    renderCoursesView();
  };

  $('selectMode').onchange = (e) => {
    selectMode = e.target.checked;
    if (!selectMode) selectedIds.clear();
    $('btnCopySelectedApa').classList.toggle('hidden', !selectMode);
    renderList();
  };
  $('btnCopySelectedApa').onclick = async () => {
    const picked = entries.filter((e) => selectedIds.has(e.id));
    if (!picked.length) return toast('未揀任何紀錄');
    const { text } = formatReferenceList(picked);
    await navigator.clipboard.writeText(text);
    toast(`已複製 ${picked.length} 筆 APA`);
  };

  // help
  $('btnHelp').onclick = () => {
    $('helpContent').innerHTML = helpHtml();
    $('helpModal').classList.remove('hidden');
  };
  $('btnCloseHelp').onclick = () => $('helpModal').classList.add('hidden');

  // export
  $('btnExport').onclick = () => $('exportModal').classList.remove('hidden');
  $('btnCloseExport').onclick = () => $('exportModal').classList.add('hidden');
  $('btnDoExport').onclick = async () => {
    const includeBlobs = $('exportIncludeBlobs').checked;
    const backup = await exportBackup({ includeBlobs });
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = URL.createObjectURL(blob);
    a.download = `論文ノート♡-備份-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    $('exportModal').classList.add('hidden');
    toast('已下載備份');
  };

  // import
  $('btnImport').onclick = () => $('importFile').click();
  $('importFile').onchange = async () => {
    const file = $('importFile').files?.[0];
    $('importFile').value = '';
    if (!file) return;
    try {
      const text = await file.text();
      pendingImport = JSON.parse(text);
      if (!Array.isArray(pendingImport.entries)) throw new Error('格式唔正確');
      $('importSummary').textContent =
        `備份含 ${pendingImport.entries.length} 筆紀錄` +
        (pendingImport.includeBlobs || (pendingImport.blobs && Object.keys(pendingImport.blobs).length)
          ? `，並有 ${Object.keys(pendingImport.blobs || {}).length} 個附件副本。`
          : '（無附件副本）。') +
        ` 匯出時間：${pendingImport.exportedAt || '未知'}。`;
      $('importModal').classList.remove('hidden');
    } catch (err) {
      toast('無法讀取備份：' + (err.message || ''));
      pendingImport = null;
    }
  };
  $('btnCloseImport').onclick = () => { pendingImport = null; $('importModal').classList.add('hidden'); };
  $('btnCancelImport').onclick = () => { pendingImport = null; $('importModal').classList.add('hidden'); };
  $('btnConfirmImport').onclick = async () => {
    if (!pendingImport) return;
    const mode = $('importMode').value;
    if (mode === 'replace' && !confirm('真係要刪走呢部裝置而家全部紀錄，再用備份取代？')) return;
    try {
      const { count } = await importBackup(pendingImport, { mode });
      pendingImport = null;
      $('importModal').classList.add('hidden');
      await refresh();
      toast(`已匯入 ${count} 筆`);
    } catch (err) {
      toast('匯入失敗：' + (err.message || ''));
    }
  };

  // close modals on backdrop
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (ev) => {
      if (ev.target === bd && bd.id !== 'viewer') {
        if (bd.id === 'editModal') closeEdit();
        else bd.classList.add('hidden');
      }
    });
  });
}

wire();
refresh().catch((err) => {
  console.error(err);
  toast('資料庫開啟失敗');
});
