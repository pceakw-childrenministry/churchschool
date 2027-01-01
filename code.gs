/**
 * Church School Ministry — PCEA Kasarani West
 *
 * Each congregation has its OWN Google Sheet (its own database) and its OWN
 * enrolment Google Form:
 *
 *   Church School Ministry — Kasarani Database     Church School Ministry — Joyvalley Database
 *     Learners   (filled by the Kasarani form)       Learners   (filled by the Joyvalley form)
 *     Teachers   (name, class, PIN)                  Teachers
 *     Attendance (one row per learner per date)      Attendance
 *     Guide                                          Guide
 *
 * Every function takes the congregation and only ever opens that congregation's
 * spreadsheet, so Kasarani data can never be read or written as Joyvalley data.
 *
 * FIRST-TIME SETUP
 *  1. Type your admin password between the quotes in INITIAL_ADMIN_PASSWORD below.
 *  2. Run setup() once (Run button, choose "setup"), and approve the permissions.
 *  3. Delete your password from INITIAL_ADMIN_PASSWORD again. It is now stored in
 *     Script Properties, not in the code.
 *     Then run setupAdmin2FA() and add the key shown in the log to an authenticator app.
 *  4. (Optional) Run migrateFromOldSheet() once to copy your old data across.
 *  5. Deploy > Manage deployments > Edit > New version > Deploy.
 */
 
/** The two founding congregations, plus any the administrator has added from the dashboard. */
const CONGREGATIONS = ['Kasarani', 'Joyvalley'].concat(addedCongregations_().filter(c => !pendingDeletes_()[c]));
function pendingDeletes_() { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PENDING_DELETE') || '{}'); }
function addedCongregations_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('EXTRA_CONGREGATIONS') || '[]');
}
const CLASSES = ['Playgroup', 'PP1', 'PP2', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4',
  'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9'];
const TIMEZONE = 'Africa/Nairobi';
 
// Joyvalley registers are shared by clusters of classes. Kasarani has no clusters.
const CLUSTERS = {
  Joyvalley: [
    { label: 'Playgroup', members: ['Playgroup'] },
    { label: 'PP1 & PP2', members: ['PP1', 'PP2'] },
    { label: 'Grade 1-3', members: ['Grade 1', 'Grade 2', 'Grade 3'] },
    { label: 'Grade 4-6', members: ['Grade 4', 'Grade 5', 'Grade 6'] },
    { label: 'Grade 7-9', members: ['Grade 7', 'Grade 8', 'Grade 9'] }
  ]
};
 
const PLACEHOLDER = 'CHANGE-ME-BEFORE-RUNNING';
const INITIAL_ADMIN_PASSWORD = PLACEHOLDER;
 
// The single spreadsheet used before the split (only needed for migrateFromOldSheet).
const OLD_SPREADSHEET_ID = '1zsNjY46J-JuhC53IOeTLM3efEk7BBAcpYcSTMLY4goI';
 
/* ============================================================
   WEB APP ENTRY
   ============================================================ */
function doGet(e) {
  const feed = calendarFeedResponse_(e);                     // ?ics=1 serves the live calendar feed
  if (feed) return feed;
  try { autoPromoteIfDue_(); } catch (err) { Logger.log('Promotion check failed: ' + err.message); }   // backup for the nightly schedule
  // Index.html has no <? ?> scriptlets, so it is served as-is. Evaluating it as a template made every
  // cold start slower for no benefit (the file is ~200 KB).
  const out = HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Church School Ministry — PCEA Kasarani West')
    // viewport-fit=cover lets iPhones report their safe areas, so the bottom menu clears the home bar
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  const logoId = props_().getProperty('LOGO_FILE_ID');           // browser-tab icon (set up by setupExtras)
  if (logoId) out.setFaviconUrl('https://drive.google.com/thumbnail?id=' + logoId + '&sz=w128');
  return out;
}

/* ============================================================
   OPTIONAL JSON API  (only used if you host Index.html outside Apps Script, e.g. on GitHub Pages)
   Inside Apps Script the page talks to the server with google.script.run and never uses this.
   Only the functions in API_ below can be called, and every one of them already checks its own
   admin or teacher token, exactly as it does when called from the page.
   ============================================================ */
function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = API_[String(req.fn)];
    if (!fn) throw new Error('Unknown request.');
    if (req.fn === 'getUpdates') try { autoPromoteIfDue_(); } catch (err) { Logger.log(err.message); }   // doGet does this for the Apps Script page
    out = { ok: true, data: fn.apply(null, Array.isArray(req.args) ? req.args : []) };
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
const API_ = {
  getUpdates: getUpdates, getAnnouncement: getAnnouncement, saveUpdate: saveUpdate, deleteUpdate: deleteUpdate,
  uploadAnnouncementImage: uploadAnnouncementImage, startVideoUpload: startVideoUpload, uploadVideoChunk: uploadVideoChunk,
  validateTeacher: validateTeacher, getEnrolmentFormUrl: getEnrolmentFormUrl, getLearners: getLearners, saveAttendance: saveAttendance,
  checkAdminLogin: checkAdminLogin, getDatabaseUrl: getDatabaseUrl, getAllTeachers: getAllTeachers, updateTeacherPin: updateTeacherPin,
  updateTeacherEmail: updateTeacherEmail, getCongregations: getCongregations, addCongregation: addCongregation,
  getCongregationStatus: getCongregationStatus, requestDeleteCode: requestDeleteCode, scheduleDeletion: scheduleDeletion,
  cancelDeletion: cancelDeletion, requestPinReset: requestPinReset, verifyResetCode: verifyResetCode, resetTeacherPin: resetTeacherPin,
  addTeacherToSheet: addTeacherToSheet, removeTeacherFromSheet: removeTeacherFromSheet, getAttendanceReport: getAttendanceReport,
  getAttendanceSummary: getAttendanceSummary, getWeeklyAttendance: getWeeklyAttendance, getOfferingReport: getOfferingReport,
  getOfferingRecords: getOfferingRecords, deleteOfferingRecord: deleteOfferingRecord, getOfferingHistory: getOfferingHistory,
  saveOffering: saveOffering, getCalendarEvents: getCalendarEvents, saveCalendarEvent: saveCalendarEvent,
  deleteCalendarEvent: deleteCalendarEvent, getCalendarFeedLinks: getCalendarFeedLinks, getPromotionStatus: getPromotionStatus,
  setPromotionAuto: setPromotionAuto, promoteNow: promoteNow, undoPromotion: undoPromotion, getGraduatesCsv: getGraduatesCsv,
  setOfficeAccess: setOfficeAccess, getOfficeReport: getOfficeReport, getGenderReport: getGenderReport, setLearnerGender: setLearnerGender
};

/* ============================================================
   HELPERS
   ============================================================ */
function props_() { return PropertiesService.getScriptProperties(); }
 
function text_(v) { return String(v == null ? '' : v).trim(); }
 
function sanitizeInput(str) {
  return typeof str === 'string' ? str.trim().substring(0, 500) : '';
}
 
function normalize(str) {
  if (!str) return '';
  return str.toString().toLowerCase().replace(/\(jss\)/g, '').replace(/jss/g, '').replace(/\s+/g, '').trim();
}
 
/** Turns a teacher's class into a register entry. Joyvalley classes in a cluster become the cluster. */
function classEntry_(c, rawClass) {
  const list = CLUSTERS[c] || [];
  const k = normalize(rawClass);
  const cl = list.find(x => normalize(x.label) === k || x.members.some(m => normalize(m) === k));
  if (!cl || cl.members.length < 2) return { rawClass: rawClass, cleanClass: normalize(rawClass), congregation: c };
  return { rawClass: cl.label, cleanClass: normalize(cl.label), congregation: c,
           members: cl.members.map(normalize), labels: cl.members };
}
 
/** Validates a congregation name against the allowed list and returns its canonical spelling. */
function cong_(c) {
  const m = CONGREGATIONS.find(x => x.toLowerCase() === text_(c).toLowerCase());
  if (!m) throw new Error('Unknown congregation.');
  return m;
}
 
const dbCache_ = {};
function db_(c) {
  c = cong_(c);
  if (!dbCache_[c]) {
    const id = props_().getProperty('DB_' + c.toUpperCase());
    if (!id) throw new Error('The ' + c + ' database is not set up yet. Run setup() once.');
    dbCache_[c] = SpreadsheetApp.openById(id);
  }
  return dbCache_[c];
}
 
function sheet_(c, name) {
  const sh = db_(c).getSheetByName(name);
  if (!sh) throw new Error('The ' + cong_(c) + ' database has no "' + name + '" tab.');
  return sh;
}
 
function normPin_(v) {
  const s = text_(v);
  return /^\d{1,4}$/.test(s) ? s.padStart(4, '0') : s;   // restores leading zeros if Sheets dropped them
}
 
function dateStr_(v, tz) {
  return v instanceof Date ? Utilities.formatDate(v, tz || TIMEZONE, 'yyyy-MM-dd') : text_(v);
}
 
/** Admin sessions: issued by checkAdminLogin, valid 30 minutes after the last admin action. */
function requireAdmin_(token) {
  const cache = CacheService.getScriptCache(), k = 'atok_' + text_(token);
  if (!token || cache.get(k) !== '1') throw new Error('Session expired. Please sign in again.');
  cache.put(k, '1', 1800);
}
 
/** Teacher sessions: issued by validateTeacher, tied to the congregations that teacher belongs to (3 hours). */
function requireTeacher_(token, c) {
  const cache = CacheService.getScriptCache(), k = 'ttok_' + text_(token);
  const v = token ? cache.get(k) : null;
  let allowed = [];
  try { allowed = JSON.parse(v || '[]'); } catch (e) { allowed = []; }
  if (!v || allowed.indexOf(cong_(c)) < 0) throw new Error('Session expired. Please sign in again.');
  cache.put(k, v, 10800);
  const nm = cache.get('tname_' + text_(token));            // keeps the name used by Offering "Recorded by" alive too
  if (nm) cache.put('tname_' + text_(token), nm, 10800);
  const pn = cache.get('tpin_' + text_(token));
  if (pn) cache.put('tpin_' + text_(token), pn, 10800);
}
 
function csv_(v) {
  const s = text_(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
 
/* ============================================================
   ONE-TIME SETUP: creates both databases and both enrolment forms
   ============================================================ */
function setup() {
  ownerOnly_();
  const p = props_();
  if (INITIAL_ADMIN_PASSWORD !== PLACEHOLDER) p.setProperty('ADMIN_PASSWORD', INITIAL_ADMIN_PASSWORD);
  if (!p.getProperty('ADMIN_PASSWORD')) {
    throw new Error('Type your admin password into INITIAL_ADMIN_PASSWORD at the top of this file, then run setup() again.');
  }
  CONGREGATIONS.forEach(buildDatabase_);
  setupExtras();
  ensureCalendarSheet_();
  showSetup();
  Logger.log('Setup complete. Now delete your password from INITIAL_ADMIN_PASSWORD at the top of this file.');
}
 
function listRule_(values, allowInvalid) {
  return SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(!!allowInvalid).build();
}
 
function styleHeader_(sh, headers) {
  sh.getRange(1, 1, 1, headers.length).setValues([headers])
    .setFontWeight('bold').setBackground('#381488').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  sh.setColumnWidths(1, headers.length, 180);
}
 
function buildDatabase_(c) {
  const p = props_(), key = c.toUpperCase();
  let ss;
  const existing = p.getProperty('DB_' + key);
  if (existing) {
    ss = SpreadsheetApp.openById(existing);
  } else {
    ss = SpreadsheetApp.create('Church School Ministry — ' + c + ' Database');
    ss.setSpreadsheetTimeZone(TIMEZONE);
    p.setProperty('DB_' + key, ss.getId());
  }
 
  // Teachers
  let t = ss.getSheetByName('Teachers') || ss.insertSheet('Teachers');
  styleHeader_(t, ['Name', 'Class', 'PIN', 'Added on', 'Email']);
  t.getRange('A:E').setNumberFormat('@');                       // plain text keeps PINs like 0123
  t.getRange('B2:B').setDataValidation(listRule_(CLASSES, false));
 
  // Attendance
  let a = ss.getSheetByName('Attendance') || ss.insertSheet('Attendance');
  styleHeader_(a, ['Date', 'Learner', 'Class', 'Status', 'Logged at']);
  a.getRange('A:A').setNumberFormat('@');                       // dates stored as yyyy-mm-dd text
  a.getRange('E:E').setNumberFormat('@');
  a.getRange('D2:D').setDataValidation(listRule_(['Present', 'Absent'], false));
 
  // Offering (one row per class per date, filled from the teacher's Offering tab)
  ensureOfferingSheet_(ss);
 
  // Learners (filled by this congregation's own enrolment form)
  if (!ss.getSheetByName('Learners')) buildEnrolment_(c, ss);
 
  // Guide
  let g = ss.getSheetByName('Guide');
  if (!g) {
    g = ss.insertSheet('Guide');
    g.getRange(1, 1, 7, 1).setValues([
      ['Church School Ministry — ' + c + ' database'],
      ['Learners: filled automatically by the ' + c + ' enrolment form. Type No in the Active column to hide a learner who has left.'],
      ['Teachers: one row per teacher per class. Add and remove teachers from the web app Admin page.'],
      ['Attendance: one row per learner per date. Saving the same class and date again updates the rows instead of duplicating them.'],
      ['Do not rename the tabs or move the header rows. The web app finds them by name.'],
      ['This database holds only ' + c + ' data. The other congregation has its own spreadsheet.'],
      ['']
    ]);
    g.getRange('A1').setFontWeight('bold').setFontSize(14);
    g.setColumnWidth(1, 760);
  }
 
  // Remove the blank default tab
  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);
  ss.setActiveSheet(ss.getSheetByName('Learners') || ss.getSheets()[0]);
}
 
function buildEnrolment_(c, ss) {
  const p = props_(), key = c.toUpperCase();
  const form = FormApp.create('Learner enrolment — ' + c + ' congregation');
  form.setDescription('Enrol a child in the Church School Ministry, PCEA Kasarani West (' + c + ' congregation).');
  form.addTextItem().setTitle('Learner full name').setRequired(true);
  form.addListItem().setTitle('Class').setChoiceValues(CLASSES).setRequired(true);
  form.addTextItem().setTitle('Parent or guardian name').setRequired(true);
  form.addTextItem().setTitle('Parent or guardian phone');
  form.setConfirmationMessage('Thank you. Your child has been enrolled.');
  try { form.setRequireLogin(false); } catch (e) { /* only applies to Workspace accounts */ }
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  SpreadsheetApp.flush();
  Utilities.sleep(3000);
 
  const fresh = SpreadsheetApp.openById(ss.getId());
  const resp = fresh.getSheets().find(s => /^Form Responses/.test(s.getName()));
  if (resp) {
    resp.setName('Learners');
    resp.getRange('F1').setValue('Active');
    styleHeader_(resp, ['Timestamp', 'Learner full name', 'Class', 'Parent or guardian name', 'Parent or guardian phone', 'Active']);
    resp.getRange('F2:F').setDataValidation(listRule_(['Yes', 'No'], true));
  }
  p.setProperty('FORM_ID_' + key, form.getId());
  p.setProperty('FORM_URL_' + key, form.getPublishedUrl());
  if (resp) addGender_(c);
}
 
/* ============================================================
   GENDER: run addGender() once from the editor to add the question to existing forms.
   The answers are kept in column H of Learners, so columns A to G do not move.
   ============================================================ */
function addGender() {
  ownerOnly_();
  CONGREGATIONS.forEach(addGender_);
  Logger.log('Gender is ready on every enrolment form. Now deploy a new version.');
}

function genderCol_(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].findIndex(h => text_(h).toLowerCase() === 'gender');
}

function addGender_(c) {
  const p = props_(), key = c.toUpperCase();
  const id = p.getProperty('DB_' + key), fid = p.getProperty('FORM_ID_' + key);
  if (!id) return;
  if (fid) {
    const form = FormApp.openById(fid);
    if (!form.getItems().some(i => i.getTitle() === 'Gender')) {
      const item = form.addMultipleChoiceItem().setTitle('Gender').setChoiceValues(['Boy', 'Girl']).setRequired(true);
      const cls = form.getItems().find(i => i.getTitle() === 'Class');
      if (cls) form.moveItem(item.getIndex(), cls.getIndex() + 1);
    }
  }
  let sh = null, col = -1;
  for (let tries = 0; tries < 10 && col < 0; tries++) {         // the form takes a moment to add its column
    SpreadsheetApp.flush();
    sh = SpreadsheetApp.openById(id).getSheetByName('Learners');
    col = genderCol_(sh);
    if (col < 0 && !fid) { if (sh.getMaxColumns() < 8) sh.insertColumnsAfter(sh.getMaxColumns(), 8 - sh.getMaxColumns()); sh.getRange('H1').setValue('Gender'); }
    else if (col < 0) Utilities.sleep(2000);
  }
  if (col < 0) throw new Error('The Gender column for ' + c + ' has not appeared yet. Run addGender() again.');
  if (sh.getMaxColumns() < 9) sh.insertColumnsAfter(sh.getMaxColumns(), 9 - sh.getMaxColumns());
  const pos = col + 1;
  if (pos !== 8) sh.moveColumns(sh.getRange(1, pos, 1, 1), pos < 8 ? 9 : 8);
  ensureLearnerNoteColumn_(sh);
  sh.getRange('H1').setFontWeight('bold').setBackground('#381488').setFontColor('#ffffff');
  sh.getRange('H2:H').setDataValidation(listRule_(['Boy', 'Girl'], true));
}

/** Logs the link to every spreadsheet and form. View > Logs (or Execution log). */
function showSetup() {
  CONGREGATIONS.forEach(c => {
    const key = c.toUpperCase();
    const id = props_().getProperty('DB_' + key);
    const fid = props_().getProperty('FORM_ID_' + key);
    Logger.log(c + ' spreadsheet: ' + (id ? SpreadsheetApp.openById(id).getUrl() : 'not set up'));
    Logger.log(c + ' enrolment form (edit): ' + (fid ? FormApp.openById(fid).getEditUrl() : 'not set up'));
    Logger.log(c + ' enrolment form (share): ' + (props_().getProperty('FORM_URL_' + key) || 'not set up'));
  });
  const calId = props_().getProperty('DB_CALENDAR');
  Logger.log('Ministry calendar spreadsheet: ' + (calId ? SpreadsheetApp.openById(calId).getUrl() : 'created the first time an event is added (or run setupOfferingAndCalendar)'));
}
 
/* ============================================================
   MIGRATION: copy the old single spreadsheet into the two new ones
   ============================================================ */
function migrateFromOldSheet() {
  ownerOnly_();
  const p = props_();
  if (p.getProperty('MIGRATED') === 'yes') {
    throw new Error('Already migrated. Running again would duplicate rows. Delete the MIGRATED script property first if you really want to repeat it.');
  }
  const old = SpreadsheetApp.openById(OLD_SPREADSHEET_ID);
  const tz = old.getSpreadsheetTimeZone() || TIMEZONE;
  const pick = v => CONGREGATIONS.find(c => c.toLowerCase() === text_(v).toLowerCase()) || CONGREGATIONS[0];
  const rowsOf = name => {
    const sh = old.getSheetByName(name);
    return sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues() : [];
  };
  const out = {};
  CONGREGATIONS.forEach(c => out[c] = { Learners: [], Teachers: [], Attendance: [] });
 
  // Old Learners: Timestamp, Name, Class, Parent, Congregation
  rowsOf('Learners').forEach(r => {
    if (!text_(r[1])) return;
    out[pick(r[4])].Learners.push([r[0], text_(r[1]), text_(r[2]), text_(r[3]), '', '']);
  });
  // Old Teachers: Name, Class, PIN, Congregation
  rowsOf('Teachers').forEach(r => {
    if (!text_(r[0])) return;
    out[pick(r[3])].Teachers.push([text_(r[0]), text_(r[1]), normPin_(r[2]), 'migrated']);
  });
  // Old Attendance: Date, Name, Class, Status, Time, Congregation
  rowsOf('Attendance').forEach(r => {
    if (!text_(r[1])) return;
    out[pick(r[5])].Attendance.push([dateStr_(r[0], tz), text_(r[1]), text_(r[2]), text_(r[3]), text_(r[4])]);
  });
 
  CONGREGATIONS.forEach(c => {
    const add = (name, rows, cols) => {
      if (!rows.length) return;
      const sh = sheet_(c, name);
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, cols).setValues(rows);
    };
    add('Learners', out[c].Learners, 6);
    add('Teachers', out[c].Teachers, 4);
    add('Attendance', out[c].Attendance, 5);
    Logger.log(c + ': ' + out[c].Learners.length + ' learners, ' + out[c].Teachers.length +
      ' teachers, ' + out[c].Attendance.length + ' attendance rows copied.');
  });
  p.setProperty('MIGRATED', 'yes');
}
 
/* ============================================================
   UPDATES FEED (shared by both congregations)
   Each post has an optional title, a message, a type, up to 6 photos and up to 3 videos, and can be
   pinned to the top. Posts live in the "Updates" tab of the calendar spreadsheet. Photos and uploaded
   videos are stored in the Drive folder "Church School Announcements".
   The single announcement used before the feed existed is copied in as the first post.
   ============================================================ */
const IMG_TYPES_ = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const VIDEO_TYPES_ = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v', 'video/webm': 'webm' };
const MAX_VIDEO_BYTES_ = 60 * 1024 * 1024;
const VIDEO_CHUNK_ = 6 * 262144;                               // Drive wants resumable chunks in multiples of 256 KB
const UPDATES_SHEET = 'Updates';
const UPDATE_HEADERS = ['ID', 'Posted', 'Title', 'Message', 'Type', 'Pinned', 'Photos', 'Videos', 'Edited'];
const UPDATE_TYPES = ['Announcement', 'Event', 'Prayer', 'Reminder', 'Celebration'];
const MAX_PHOTOS = 6, MAX_VIDEOS = 3;
const CK_UPDATES_ = 'updates_v2', CK_EVENTS_ = 'events_v2';

function imgUrl_(id) { return 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1000'; }

function jsonProp_(key) {
  try { return JSON.parse(props_().getProperty(key) || '[]'); } catch (e) { return []; }
}

/* Short-lived copies of public data, so most page loads never open a spreadsheet. Anything over the
   cache's 100 KB limit simply is not cached. Saving or deleting clears the copy straight away. */
function cacheGetJson_(k) {
  try { const v = CacheService.getScriptCache().get(k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
function cachePutJson_(k, o) {
  try { CacheService.getScriptCache().put(k, JSON.stringify(o), 21600); } catch (e) { /* too big or cache busy */ }
}
function cacheDrop_(k) {
  try { CacheService.getScriptCache().remove(k); } catch (e) { /* ignore */ }
}

function getAnnFolder_() {
  const p = props_();
  const id = p.getProperty('ANN_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* recreate below */ } }
  const f = DriveApp.createFolder('Church School Announcements');
  p.setProperty('ANN_FOLDER_ID', f.getId());
  return f;
}

function shareLink_(file) {
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* org policy may block public links */ }
}

function nowStr_() { return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm'); }
function clip_(v, n) { return String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim().substring(0, n); }
function safeJson_(s, fallback) { try { const v = JSON.parse(s); return v == null ? fallback : v; } catch (e) { return fallback; } }

/** Creates the Updates tab on first use and copies the old single announcement into it. */
function ensureUpdatesSheet_(alreadyLocked) {
  const ss0 = calendarSpreadsheet_(false);
  const found = ss0 && ss0.getSheetByName(UPDATES_SHEET);
  if (found) return found;
  const lock = alreadyLocked ? null : LockService.getScriptLock();
  if (lock) lock.waitLock(20000);
  try {
    const ss = calendarSpreadsheet_(true);
    let sh = ss.getSheetByName(UPDATES_SHEET);
    if (sh) return sh;
    sh = ss.insertSheet(UPDATES_SHEET);
    styleHeader_(sh, UPDATE_HEADERS);
    sh.getRange('A:I').setNumberFormat('@');
    sh.setColumnWidth(4, 360);
    const text = props_().getProperty('ANNOUNCEMENT') || '', ids = jsonProp_('ANNOUNCEMENT_IMAGES');
    if (text || ids.length) {
      sh.getRange(2, 1, 1, 9).setValues([['up' + Utilities.getUuid().replace(/-/g, '').substring(0, 10), nowStr_(), '', text,
        'Announcement', '', JSON.stringify(ids), '[]', '']]);
    }
    return sh;
  } finally {
    if (lock) lock.releaseLock();
  }
}

/** Videos are stored as { k: kind, id | u, up? }. Links are turned into a kind plus an id, so the page
 *  only ever builds players for YouTube, Vimeo, Google Drive and Facebook from a checked id. */
function parseVideoUrl_(raw) {
  const s = text_(raw);
  let m;
  if ((m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/i.exec(s))) return { k: 'yt', id: m[1] };
  if ((m = /vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,12})/i.exec(s))) return { k: 'vi', id: m[1] };
  if ((m = /drive\.google\.com\/(?:file\/d\/|open\?(?:[^#]*&)?id=|uc\?(?:[^#]*&)?id=)([\w-]{10,80})/i.exec(s))) return { k: 'dr', id: m[1] };
  if (/^https:\/\/(?:www\.|m\.|web\.)?facebook\.com\/[^\s]{6,400}$/i.test(s) && /video|watch|reel/i.test(s)) return { k: 'fb', u: s };
  if (/^https:\/\/fb\.watch\/[\w-]{4,40}\/?$/i.test(s)) return { k: 'fb', u: s };
  if (/^https:\/\/[^\s"'<>]{4,500}\.(?:mp4|webm|mov|m4v)(?:\?[^\s"'<>]*)?$/i.test(s)) return { k: 'mp4', u: s };
  return null;
}

function normVideo_(v, uploaded) {
  if (typeof v === 'string') return parseVideoUrl_(v);
  if (!v || typeof v !== 'object') return null;
  if (v.url) return parseVideoUrl_(v.url);
  const k = text_(v.k);
  if (k === 'yt' && /^[\w-]{11}$/.test(text_(v.id))) return { k: k, id: text_(v.id) };
  if (k === 'vi' && /^\d{5,12}$/.test(text_(v.id))) return { k: k, id: text_(v.id) };
  if (k === 'dr' && /^[\w-]{10,80}$/.test(text_(v.id))) {
    const o = { k: k, id: text_(v.id) };
    if (uploaded.indexOf(o.id) >= 0) o.up = 1;
    return o;
  }
  if (k === 'fb' || k === 'mp4') { const p = parseVideoUrl_(v.u); return p && p.k === k ? p : null; }
  return null;
}

function readPosts_() {
  const sh = ensureUpdatesSheet_(false);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const start = Math.max(2, last - 119);                         // newest 120 rows are plenty
  return sh.getRange(start, 1, last - start + 1, 9).getValues().map(r => ({
    id: text_(r[0]), at: text_(r[1]), title: text_(r[2]), body: text_(r[3]), type: text_(r[4]) || 'Announcement',
    pin: text_(r[5]).toLowerCase() === 'yes', imageIds: safeJson_(r[6], []), videos: safeJson_(r[7], []), edited: text_(r[8])
  })).filter(p => p.id && (p.title || p.body || p.imageIds.length || p.videos.length))
    .sort((a, b) => (b.pin - a.pin) || b.at.localeCompare(a.at))
    .slice(0, 60)
    .map(p => ({ id: p.id, at: p.at, title: p.title, body: p.body, type: p.type, pin: p.pin, edited: p.edited,
                 images: p.imageIds.map(id => ({ id: id, url: imgUrl_(id) })), videos: p.videos }));
}

/** Public: the feed, pinned posts first and then newest first. */
function getUpdates() {
  let posts = cacheGetJson_(CK_UPDATES_);
  if (!posts) { posts = readPosts_(); cachePutJson_(CK_UPDATES_, posts); }
  return { posts: posts, types: UPDATE_TYPES, now: nowStr_() };
}

/** Kept so older pages still work: the newest post, in the old single-announcement shape. */
function getAnnouncement() {
  const p = getUpdates().posts[0];
  const text = p ? [p.title, p.body].filter(Boolean).join('\n\n') : '';
  return { text: text || 'No current announcements. Have a blessed week!', images: p ? p.images : [], hasContent: !!text || !!(p && p.images.length) };
}

/** Admin: uploads one photo (a data URL already shrunk by the page) and returns its id and link. */
function uploadAnnouncementImage(dataUrl, filename, token) {
  requireAdmin_(token);
  const s = String(dataUrl || '');
  const comma = s.indexOf(',');
  const m = /^data:(image\/[\w.+-]+);base64$/i.exec(s.substring(0, comma));
  if (comma < 0 || !m || !IMG_TYPES_[m[1].toLowerCase()]) throw new Error('Only JPG, PNG, WebP or GIF photos are allowed.');
  const bytes = Utilities.base64Decode(s.substring(comma + 1));
  if (bytes.length > 4 * 1024 * 1024) throw new Error('That photo is too large (4 MB limit).');
  const mime = m[1].toLowerCase();
  const base = text_(filename).replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').substring(0, 40) || 'photo';
  const file = getAnnFolder_().createFile(Utilities.newBlob(bytes, mime, 'ann-' + Date.now() + '-' + base + '.' + IMG_TYPES_[mime]));
  shareLink_(file);
  const id = file.getId();
  rememberUpload_(id);
  return { id: id, url: imgUrl_(id) };
}

function rememberUpload_(id) {
  const uploaded = jsonProp_('ANN_UPLOADED').concat(id).slice(-400);
  props_().setProperty('ANN_UPLOADED', JSON.stringify(uploaded));
}

/** Drive ids still used by the posts in rows other than skipRow (so shared files are never trashed). */
function mediaInUse_(sh, skipRow) {
  const used = {};
  const last = sh.getLastRow();
  if (last < 2) return used;
  sh.getRange(2, 7, last - 1, 2).getValues().forEach((r, i) => {
    if (i + 2 === skipRow) return;
    safeJson_(r[0], []).forEach(id => { used[id] = 1; });
    safeJson_(r[1], []).forEach(v => { if (v && v.id) used[v.id] = 1; });
  });
  return used;
}

function trashIds_(ids) {
  ids.forEach(id => { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* already gone */ } });
}

/** Admin: adds a post, or updates it when entry.id names an existing one. */
function saveUpdate(entry, token) {
  requireAdmin_(token);
  entry = entry || {};
  const title = clip_(entry.title, 100), body = clip_(entry.body, 2000);
  const type = UPDATE_TYPES.find(t => t.toLowerCase() === text_(entry.type).toLowerCase()) || 'Announcement';
  const uploaded = jsonProp_('ANN_UPLOADED');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ensureUpdatesSheet_(true);
    const id = text_(entry.id);
    let row = 0, oldPhotos = [], oldVideos = [], posted = nowStr_();
    if (id && sh.getLastRow() > 1) {
      const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
      const i = ids.findIndex(r => text_(r[0]) === id);
      if (i < 0) throw new Error('That post no longer exists. Refresh the list.');
      row = i + 2;
      const old = sh.getRange(row, 1, 1, 9).getValues()[0];
      posted = text_(old[1]) || posted;
      oldPhotos = safeJson_(old[6], []);
      oldVideos = safeJson_(old[7], []);
    }
    const allowed = uploaded.concat(oldPhotos);
    const photos = (Array.isArray(entry.images) ? entry.images : []).map(String)
      .filter((v, i, a) => a.indexOf(v) === i && allowed.indexOf(v) >= 0).slice(0, MAX_PHOTOS);
    const videos = (Array.isArray(entry.videos) ? entry.videos : []).map(v => normVideo_(v, uploaded)).filter(Boolean)
      .filter((v, i, a) => a.findIndex(x => x.k === v.k && (x.id || x.u) === (v.id || v.u)) === i).slice(0, MAX_VIDEOS);
    if (!title && !body && !photos.length && !videos.length) throw new Error('Write a message, or add a photo or video, before posting.');

    const values = [[row ? id : 'up' + Utilities.getUuid().replace(/-/g, '').substring(0, 10), posted, title, body, type,
      entry.pin ? 'yes' : '', JSON.stringify(photos), JSON.stringify(videos), row ? nowStr_() : '']];
    sh.getRange(row || sh.getLastRow() + 1, 1, 1, 9).setValues(values);

    // files this post no longer shows go to the Drive trash, unless another post still uses them
    const used = mediaInUse_(sh, row || sh.getLastRow());
    trashIds_(oldPhotos.filter(x => photos.indexOf(x) < 0 && !used[x]));
    trashIds_(oldVideos.filter(v => v && v.up && !videos.some(n => n.id === v.id) && !used[v.id]).map(v => v.id));
    cacheDrop_(CK_UPDATES_);
    return { id: values[0][0], updated: !!row };
  } finally {
    lock.releaseLock();
  }
}

/** Admin: removes a post and the files only it used. */
function deleteUpdate(id, token) {
  requireAdmin_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ensureUpdatesSheet_(true);
    if (sh.getLastRow() < 2) return false;
    const i = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().findIndex(r => text_(r[0]) === text_(id));
    if (i < 0) return false;
    const row = i + 2, old = sh.getRange(row, 1, 1, 9).getValues()[0];
    const used = mediaInUse_(sh, row);
    trashIds_(safeJson_(old[6], []).filter(x => !used[x]));
    trashIds_(safeJson_(old[7], []).filter(v => v && v.up && !used[v.id]).map(v => v.id));
    sh.deleteRow(row);
    cacheDrop_(CK_UPDATES_);
    return true;
  } finally {
    lock.releaseLock();
  }
}

/* ---------- video upload from the admin's phone or computer (resumable, one chunk per call) ----------
   The page sends the file in 1.5 MB pieces. Each piece is passed straight on to Google Drive, so the
   server never holds the whole video in memory. Needs the "external request" permission: run
   authorizeVideoUpload() once from the script editor, then deploy a new version. */
function authorizeVideoUpload() {
  ownerOnly_();
  const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  Logger.log('Video upload permission is ready (Drive answered ' + r.getResponseCode() + '). Now deploy a new version.');
}

function startVideoUpload(filename, mime, size, token) {
  requireAdmin_(token);
  mime = text_(mime).toLowerCase();
  size = Number(size);
  if (!VIDEO_TYPES_[mime]) throw new Error('Only MP4, MOV, M4V or WebM videos can be uploaded. You can also paste a YouTube or Google Drive link.');
  if (!(size > 0) || size > MAX_VIDEO_BYTES_) throw new Error('That video is larger than 60 MB. Upload it to YouTube or Google Drive and paste the link instead.');
  const base = text_(filename).replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').substring(0, 40) || 'video';
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size) },
    payload: JSON.stringify({ name: 'ann-' + Date.now() + '-' + base + '.' + VIDEO_TYPES_[mime], parents: [getAnnFolder_().getId()], mimeType: mime }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Google Drive did not accept the upload (code ' + res.getResponseCode() + '). Paste a link instead.');
  const h = res.getAllHeaders();
  const loc = h.Location || h.location;
  if (!loc) throw new Error('Google Drive did not start the upload. Paste a link instead.');
  const uploadId = Utilities.getUuid();
  CacheService.getScriptCache().put('vup_' + uploadId, JSON.stringify({ url: String(loc), size: size, mime: mime }), 21600);
  return { uploadId: uploadId, chunk: VIDEO_CHUNK_ };
}

function uploadVideoChunk(uploadId, offset, base64, token) {
  requireAdmin_(token);
  const cache = CacheService.getScriptCache();
  const raw = cache.get('vup_' + text_(uploadId));
  if (!raw) throw new Error('This upload expired. Choose the video again.');
  const s = JSON.parse(raw), bytes = Utilities.base64Decode(String(base64 || '')), off = Number(offset);
  const end = off + bytes.length - 1;
  if (!(off >= 0) || !bytes.length || end >= s.size) throw new Error('The upload went out of step. Choose the video again.');
  const res = UrlFetchApp.fetch(s.url, {
    method: 'put', contentType: s.mime, payload: bytes, muteHttpExceptions: true,
    headers: { 'Content-Range': 'bytes ' + off + '-' + end + '/' + s.size }
  });
  const code = res.getResponseCode();
  if (code === 308) return { done: false };
  if (code === 200 || code === 201) {
    const id = JSON.parse(res.getContentText()).id;
    try { shareLink_(DriveApp.getFileById(id)); } catch (e) { /* link sharing may be blocked by the organisation */ }
    rememberUpload_(id);
    cache.remove('vup_' + text_(uploadId));
    return { done: true, id: id };
  }
  throw new Error('The video upload stopped (code ' + code + '). Choose the video again, or paste a link.');
}

/** Run once (setup() does this too): creates the photo folder and puts the PCEA logo in Drive for the browser-tab icon. */
function setupExtras() {
  ownerOnly_();
  getAnnFolder_();
  const p = props_();
  let ok = false;
  const id = p.getProperty('LOGO_FILE_ID');
  if (id) { try { DriveApp.getFileById(id); ok = true; } catch (e) { ok = false; } }
  if (!ok) {
    const file = getAnnFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(FAVICON_PNG_B64), 'image/png', 'pcea-logo.png'));
    shareLink_(file);
    p.setProperty('LOGO_FILE_ID', file.getId());
  }
  Logger.log('Announcement photo folder and logo are ready. Deploy a new version to show the logo on the browser tab.');
}
 
/* ============================================================
   TEACHER LOGIN (looks in both databases, returns every class the teacher has)
   ============================================================ */
function validateTeacher(name, pin) {
  const n = text_(name).toLowerCase(), pn = normPin_(pin);
  if (!n || !pn) return null;
 
  const cache = CacheService.getScriptCache();
  const key = 'tfail_' + Utilities.base64EncodeWebSafe(n).substring(0, 100);
  if (Number(cache.get(key) || 0) >= 5) return null;            // locked for 10 minutes
 
  const matches = [], office = {};
  CONGREGATIONS.forEach(c => {
    const id = props_().getProperty('DB_' + c.toUpperCase());
    if (!id) return;
    const sh = SpreadsheetApp.openById(id).getSheetByName('Teachers');
    if (!sh || sh.getLastRow() < 2) return;
    sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(r => {
      if (text_(r[0]).toLowerCase() === n && normPin_(r[2]) === pn) {
        if (text_(r[5]) === 'Yes') office[c] = true;
        const e = Object.assign({ name: text_(r[0]) }, classEntry_(c, text_(r[1])));
        // a teacher listed under several classes of one cluster gets that cluster once
        if (!e.members || !matches.some(m => m.congregation === c && m.cleanClass === e.cleanClass)) matches.push(e);
      }
    });
  });
 
  if (!matches.length) {
    cache.put(key, String(Number(cache.get(key) || 0) + 1), 600);
    return null;
  }
  cache.remove(key);
  const token = Utilities.getUuid();
  cache.put('ttok_' + token, JSON.stringify(matches.map(m => m.congregation)), 10800);
  cache.put('tname_' + token, matches[0].name, 10800);           // used for "Recorded by" on offering records
  cache.put('tpin_' + token, pn, 10800);                         // identifies this login for the Office tab
  return {
    token: token,
    name: matches[0].name,
    congregations: matches.map(m => ({ rawClass: m.rawClass, cleanClass: m.cleanClass, congregation: m.congregation,
                                       members: m.members || null, labels: m.labels || null,
                                       office: !!office[m.congregation] }))
  };
}
 
/* ============================================================
   LEARNERS (this congregation's database only)
   ============================================================ */
function getLearners(congregation, token) {
  const c = cong_(congregation);
  requireTeacher_(token, c);
  const sh = sheet_(c, 'Learners');
  if (sh.getLastRow() < 2) return [];
  const width = Math.max(6, sh.getLastColumn());
  // Columns: 0 Timestamp, 1 Name, 2 Class, 3 Parent, 4 Phone, 5 Active (blank = active)
  const g = genderCol_(sh);
  return sh.getRange(2, 1, sh.getLastRow() - 1, width).getValues()
    .filter(r => text_(r[1]) && text_(r[5]).toLowerCase() !== 'no')
    .map(r => ({
      name: text_(r[1]),
      displayClass: text_(r[2]),
      matchClass: normalize(r[2]),
      parent: text_(r[3]),
      gender: g < 0 ? null : text_(r[g]),
      congregation: c
    }));
}
 
/** Teacher: fills in the gender of a child enrolled before the question existed. Never overwrites an answer. */
function setLearnerGender(name, className, gender, congregation, token) {
  const c = cong_(congregation);
  requireTeacher_(token, c);
  if (gender !== 'Boy' && gender !== 'Girl') throw new Error('Choose Boy or Girl.');
  const sh = sheet_(c, 'Learners'), g = genderCol_(sh);
  if (g < 0 || sh.getLastRow() < 2) return false;
  let done = false;
  sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues().forEach((r, i) => {
    if (text_(r[1]) === text_(name) && normalize(r[2]) === normalize(className) && !text_(r[g])) {
      sh.getRange(i + 2, g + 1).setValue(gender);
      done = true;
    }
  });
  return done;
}

function getEnrolmentFormUrl(congregation) {
  return props_().getProperty('FORM_URL_' + cong_(congregation).toUpperCase()) || '';
}
 
function getDatabaseUrl(congregation, token) {
  requireAdmin_(token);
  return db_(congregation).getUrl();
}
 
/* ============================================================
   ATTENDANCE (saving the same learner and date again updates the row)
   ============================================================ */
function saveAttendance(records, selectedDate, congregation, token) {
  const c = cong_(congregation);
  requireTeacher_(token, c);
  const date = text_(selectedDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid date.');
  if (!Array.isArray(records) || records.length === 0 || records.length > 500) throw new Error('Invalid records.');
 
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(c, 'Attendance');
    const tz = db_(c).getSpreadsheetTimeZone() || TIMEZONE;
    const logged = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm');
    const last = sh.getLastRow();
    const existing = last > 1 ? sh.getRange(2, 1, last - 1, 5).getValues() : [];
    const keyOf = (d, n, cl) => d + '|' + text_(n).toLowerCase() + '|' + normalize(cl);
    const index = new Map();
    existing.forEach((r, i) => index.set(keyOf(dateStr_(r[0], tz), r[1], r[2]), i));
 
    let changed = false;
    const fresh = [];
    records.forEach(r => {
      const status = r.status === 'Present' ? 'Present' : 'Absent';
      const row = [date, sanitizeInput(r.name), sanitizeInput(r.className), status, logged];
      const k = keyOf(date, row[1], row[2]);
      if (index.has(k)) { existing[index.get(k)] = row; changed = true; }
      else fresh.push(row);
    });
 
    if (changed) sh.getRange(2, 1, existing.length, 5).setValues(existing);
    if (fresh.length) sh.getRange(sh.getLastRow() + 1, 1, fresh.length, 5).setValues(fresh);
    return true;
  } finally {
    lock.releaseLock();
  }
}
 
/* ============================================================
   TEACHER MANAGEMENT (admin): every call names its congregation
   ============================================================ */
function getAllTeachers(congregation, token) {
  requireAdmin_(token);
  return teachersOf_(congregation);
}
 
function teachersOf_(congregation) {
  const c = cong_(congregation);
  const sh = teacherSheet_(c);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues()
    .map((r, i) => ({ name: text_(r[0]), className: text_(r[1]), email: text_(r[4]), office: text_(r[5]) === 'Yes', congregation: c, rowIndex: i + 2 }))
    .filter(t => t.name);
}
 
function addTeacherToSheet(name, className, pin, congregation, token, email) {
  requireAdmin_(token);
  const c = cong_(congregation);
  const n = sanitizeInput(name), pn = text_(pin), em = text_(email).toLowerCase();
  if (em && !isEmail_(em)) return false;
  if (!n || !/^\d{4}$/.test(pn) || CLASSES.indexOf(className) < 0) return false;
  const sh = sheet_(c, 'Teachers');
  const dup = teachersOf_(c).some(t => t.name.toLowerCase() === n.toLowerCase() && t.className === className);
  if (dup) return false;
  const added = Utilities.formatDate(new Date(), db_(c).getSpreadsheetTimeZone() || TIMEZONE, 'yyyy-MM-dd');
  const range = sh.getRange(sh.getLastRow() + 1, 1, 1, 5);
  range.setNumberFormat('@').setValues([[n, className, pn, added, em]]);
  return true;
}
 
/** Confirms the row still belongs to the teacher the admin clicked, so a stale list cannot hit the wrong person. */
function teacherRowOk_(sh, rowIndex, name) {
  const r = Number(rowIndex);
  if (!(r >= 2 && r <= sh.getLastRow())) return false;
  return !name || text_(sh.getRange(r, 1).getValue()).toLowerCase() === text_(name).toLowerCase();
}
 
function updateTeacherPin(rowIndex, newPin, congregation, name, token) {
  requireAdmin_(token);
  if (!/^\d{4}$/.test(text_(newPin))) return false;
  const sh = sheet_(congregation, 'Teachers');
  if (!teacherRowOk_(sh, rowIndex, name)) return false;
  sh.getRange(Number(rowIndex), 3).setNumberFormat('@').setValue(text_(newPin));
  return true;
}
 
function removeTeacherFromSheet(rowIndex, congregation, name, token) {
  requireAdmin_(token);
  const sh = sheet_(congregation, 'Teachers');
  if (!teacherRowOk_(sh, rowIndex, name)) return false;
  sh.deleteRow(Number(rowIndex));
  return true;
}
 
/** Admin: gives or removes Office access for one teacher login (same name and PIN). Not admin rights. */
function setOfficeAccess(rowIndex, allow, congregation, name, token) {
  requireAdmin_(token);
  const sh = teacherSheet_(cong_(congregation));
  if (!teacherRowOk_(sh, rowIndex, name)) return false;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
  const pick = rows[Number(rowIndex) - 2];
  rows.forEach((r, i) => {
    if (text_(r[0]).toLowerCase() === text_(pick[0]).toLowerCase() && normPin_(r[2]) === normPin_(pick[2]))
      sh.getRange(i + 2, 6).setValue(allow ? 'Yes' : '');
  });
  return true;
}

/** Checked on every request, so removing access takes effect at once. */
function requireOffice_(token, c) {
  requireTeacher_(token, c);
  const n = teacherName_(token).toLowerCase(), pn = CacheService.getScriptCache().get('tpin_' + text_(token));
  const sh = teacherSheet_(c);
  const ok = sh.getLastRow() > 1 && sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues()
    .some(r => text_(r[0]).toLowerCase() === n && normPin_(r[2]) === pn && text_(r[5]) === 'Yes');
  if (!ok) throw new Error('You do not have Office access.');
}

/* ============================================================
   ADMIN LOGIN: password + authenticator app code (TOTP)
   ============================================================ */
/** Stops web visitors from calling editor-only functions. */
function ownerOnly_() {
  const a = Session.getActiveUser().getEmail();
  if (!a || a !== Session.getEffectiveUser().getEmail()) throw new Error('Run this from the Apps Script editor as the project owner.');
}
 
function sha_(s) { return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
 
/** Run from the editor. Running it again replaces the key and all recovery codes. */
function setupAdmin2FA() {
  ownerOnly_();
  const key = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid()).slice(0, 20);
  const bits = key.map(b => (b & 255).toString(2).padStart(8, '0')).join('');
  const secret = bits.match(/.{5}/g).map(x => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(x, 2)]).join('');
  const codes = Array.from({ length: 8 }, () => Utilities.getUuid().replace(/-/g, '').slice(0, 10));
  props_().setProperties({ ADMIN_TOTP_KEY: Utilities.base64Encode(key), ADMIN_RECOVERY: JSON.stringify(codes.map(sha_)), ADMIN_TOTP_LAST: '0' });
  Logger.log('Authenticator app > Add account > Enter a setup key (time based): ' + secret);
  Logger.log('One-time recovery codes. Write them down and keep them safe:\n' + codes.join('\n'));
}
 
function totp_(key, step) {
  const msg = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 7, s = step; i >= 0; i--, s = Math.floor(s / 256)) msg[i] = (s % 256) << 24 >> 24;
  const h = Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_1, msg, key);
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | ((h[o + 1] & 255) << 16) | ((h[o + 2] & 255) << 8) | (h[o + 3] & 255);
  return String(n % 1000000).padStart(6, '0');
}
 
/** Accepts a current code (each usable once) or an unused recovery code. */
function secondFactorOk_(code) {
  const p = props_(), c = text_(code).replace(/[\s-]/g, '').toLowerCase();
  if (/^\d{6}$/.test(c)) {
    const key = Utilities.base64Decode(p.getProperty('ADMIN_TOTP_KEY'));
    const now = Math.floor(Date.now() / 30000), last = Number(p.getProperty('ADMIN_TOTP_LAST') || 0);
    for (let s = now - 1; s <= now + 1; s++) {
      if (s > last && totp_(key, s) === c) { p.setProperty('ADMIN_TOTP_LAST', String(s)); return true; }
    }
    return false;
  }
  const list = JSON.parse(p.getProperty('ADMIN_RECOVERY') || '[]'), i = list.indexOf(sha_(c));
  if (i < 0) return false;
  list.splice(i, 1);
  p.setProperty('ADMIN_RECOVERY', JSON.stringify(list));
  return true;
}
 
function checkAdminLogin(pw, code) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cache = CacheService.getScriptCache();
    const fails = Number(cache.get('admin_fail') || 0);
    if (fails >= 5) return false;                                  // locked for 10 minutes
    const stored = props_().getProperty('ADMIN_PASSWORD') || '';
    let ok = stored !== '' && String(pw) === stored;
    if (ok && !props_().getProperty('ADMIN_TOTP_KEY')) throw new Error('Two-step verification is not set up. Run setupAdmin2FA() in the script editor.');
    ok = ok && secondFactorOk_(code);
    if (!ok) { cache.put('admin_fail', String(fails + 1), 600); return false; }
    cache.remove('admin_fail');
    const token = Utilities.getUuid();
    cache.put('atok_' + token, '1', 1800);
    return token;
  } finally {
    lock.releaseLock();
  }
}
 
/* ============================================================
   TEACHER PIN RESET (emailed one-time code)
   ============================================================ */
function isEmail_(s) { return /^[^\s@=+]+[^\s@]*@[^\s@]+\.[^\s@]+$/.test(s); }
 
/** The Teachers tab, adding the Email column to databases created before it existed. */
function teacherSheet_(c) {
  const sh = sheet_(c, 'Teachers');
  if (text_(sh.getRange('E1').getValue()) !== 'Email') {
    sh.getRange('E:E').setNumberFormat('@');
    sh.getRange('E1').setValue('Email').setFontWeight('bold').setBackground('#381488').setFontColor('#ffffff');
  }
  if (text_(sh.getRange('F1').getValue()) !== 'Office') {
    sh.getRange('F1').setValue('Office').setFontWeight('bold').setBackground('#381488').setFontColor('#ffffff');
  }
  return sh;
}
 
function updateTeacherEmail(rowIndex, email, congregation, name, token) {
  requireAdmin_(token);
  const em = text_(email).toLowerCase(), sh = teacherSheet_(congregation);
  if ((em && !isEmail_(em)) || !teacherRowOk_(sh, rowIndex, name)) return false;
  sh.getRange(Number(rowIndex), 5).setNumberFormat('@').setValue(em);
  return true;
}
 
/** Rows with this name and email, plus rows with no email that share the same PIN (the same login). */
function resetRows_(n, em) {
  const all = [];
  CONGREGATIONS.forEach(c => {
    const sh = teacherSheet_(c);
    if (sh.getLastRow() < 2) return;
    sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach((r, i) => {
      if (text_(r[0]).toLowerCase() === n) all.push({ sh: sh, row: i + 2, pin: normPin_(r[2]), email: text_(r[4]).toLowerCase() });
    });
  });
  const pins = all.filter(x => x.email === em).map(x => x.pin);
  return all.filter(x => x.email === em || (!x.email && pins.indexOf(x.pin) >= 0));
}
 
/** Always returns true, so visitors cannot discover who is registered. */
function requestPinReset(name, email) {
  const n = text_(name).toLowerCase(), em = text_(email).toLowerCase();
  if (!n || !isEmail_(em)) return true;
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cache = CacheService.getScriptCache(), id = sha_(n + '|' + em);
    const sent = Number(cache.get('rreq_' + id) || 0);
    if (sent >= 3 || !resetRows_(n, em).length) return true;       // at most 3 emails an hour
    const code = String(parseInt(Utilities.getUuid().slice(0, 8), 16) % 1000000).padStart(6, '0');
    cache.put('rcode_' + id, JSON.stringify({ h: sha_(code), tries: 0, exp: Date.now() + 600000 }), 600);
    cache.put('rreq_' + id, String(sent + 1), 3600);
    MailApp.sendEmail(em, 'Church School PIN reset code',
      'Your reset code is ' + code + '. It expires in 10 minutes. If you did not ask for it, ignore this email.');
    return true;
  } finally {
    lock.releaseLock();
  }
}
 
/** Step 2: checks the emailed code. Returns a one-time ticket that allows step 3, or false. */
function verifyResetCode(name, email, code) {
  const n = text_(name).toLowerCase(), em = text_(email).toLowerCase();
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cache = CacheService.getScriptCache(), k = 'rcode_' + sha_(n + '|' + em);
    const e = JSON.parse(cache.get(k) || 'null');
    if (!e || !e.h || e.tries >= 5 || Date.now() > e.exp) return false;
    if (sha_(text_(code)) !== e.h) {
      e.tries++;
      cache.put(k, JSON.stringify(e), Math.max(1, Math.round((e.exp - Date.now()) / 1000)));
      return false;
    }
    const ticket = Utilities.getUuid();                            // replaces the code, so it works only once
    cache.put(k, JSON.stringify({ t: sha_(ticket), exp: Date.now() + 600000 }), 600);
    return ticket;
  } finally {
    lock.releaseLock();
  }
}
 
/** Step 3: saves the new PIN, only with the ticket from step 2. */
function resetTeacherPin(name, email, ticket, newPin) {
  const n = text_(name).toLowerCase(), em = text_(email).toLowerCase(), pin = text_(newPin);
  if (!/^\d{4}$/.test(pin)) return false;
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const cache = CacheService.getScriptCache(), k = 'rcode_' + sha_(n + '|' + em);
    const e = JSON.parse(cache.get(k) || 'null');
    if (!e || !e.t || Date.now() > e.exp || sha_(text_(ticket)) !== e.t) return false;
    cache.remove(k);
    const rows = resetRows_(n, em);
    rows.forEach(x => x.sh.getRange(x.row, 3).setNumberFormat('@').setValue(pin));
    cache.remove('tfail_' + Utilities.base64EncodeWebSafe(n).substring(0, 100));
    if (rows.length) MailApp.sendEmail(em, 'Church School PIN changed', 'Your PIN was just changed. If this was not you, tell your administrator.');
    return rows.length > 0;
  } finally {
    lock.releaseLock();
  }
}
 
/* ============================================================
   NEW CONGREGATION (admin session + password + fresh authenticator code)
   ============================================================ */
const MAX_CONGREGATIONS = 10;
 
function getCongregations() { return CONGREGATIONS; }
 
function addCongregation(name, confirmName, password, code, token) {
  requireAdmin_(token);
  const no = msg => ({ ok: false, msg: msg });
  const n = text_(name).replace(/\s+/g, ' ');
  if (!/^[A-Za-z][A-Za-z' -]{1,28}[A-Za-z]$/.test(n)) return no('Use 3 to 30 letters. Spaces, hyphens and apostrophes are allowed.');
  if (n !== text_(confirmName).replace(/\s+/g, ' ')) return no('The two names do not match.');
 
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = props_(), cache = CacheService.getScriptCache();
    const added = addedCongregations_();                           // read again inside the lock
    const all = ['Kasarani', 'Joyvalley'].concat(added);
    const flat = s => s.toLowerCase().replace(/[^a-z]/g, '');
    if (flat(n) === 'all' || all.some(c => flat(c) === flat(n))) return no('That congregation already exists or the name is reserved.');
    if (all.length >= MAX_CONGREGATIONS) return no('The limit of ' + MAX_CONGREGATIONS + ' congregations has been reached.');
 
    const fails = Number(cache.get('admin_fail') || 0);
    if (fails >= 5) return no('Too many failed attempts. Wait 10 minutes.');
    const verified = String(password) === p.getProperty('ADMIN_PASSWORD') &&
      /^\d{6}$/.test(text_(code)) && secondFactorOk_(code);        // recovery codes are not accepted here
    if (!verified) {
      cache.put('admin_fail', String(fails + 1), 600);
      return no('Verification failed. Use your password and a new authenticator code.');
    }
 
    const key = n.toUpperCase(), existed = !!p.getProperty('DB_' + key);
    try {
      buildDatabase_(n);
      if (!p.getProperty('FORM_URL_' + key)) throw new Error('The enrolment form was not created.');
    } catch (err) {
      if (!existed) {                                              // undo a half-finished setup
        [p.getProperty('DB_' + key), p.getProperty('FORM_ID_' + key)].forEach(id => {
          if (id) try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { Logger.log(e.message); }
        });
        ['DB_', 'FORM_ID_', 'FORM_URL_'].forEach(x => p.deleteProperty(x + key));
      }
      Logger.log('New congregation failed: ' + err.message);
      return no('Setup failed, so the congregation was not added. Try again.');
    }
    p.setProperty('EXTRA_CONGREGATIONS', JSON.stringify(added.concat(n)));   // registered only after success
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'New congregation added: ' + n,
        'The congregation "' + n + '" was added on ' + Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm') +
        ' from the admin dashboard. If this was not you, change the admin password and run setupAdmin2FA() at once.');
    } catch (e) { Logger.log('Alert email failed: ' + e.message); }
    return { ok: true, name: n };
  } finally {
    lock.releaseLock();
  }
}
 
/* ============================================================
   REMOVE A CONGREGATION: 3 checks, then 24 hours inactive, then Drive trash.
   Kasarani and Joyvalley can never be removed.
   ============================================================ */
function alertOwner_(subject, body) {
  try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, body); } catch (e) { Logger.log('Email failed: ' + e.message); }
}
 
function setFormOpen_(name, open) {
  const id = props_().getProperty('FORM_ID_' + name.toUpperCase());
  if (id) try { FormApp.openById(id).setAcceptingResponses(open); } catch (e) { Logger.log(e.message); }
}
 
function getCongregationStatus(token) {
  requireAdmin_(token);
  const pend = pendingDeletes_();
  return {
    removable: addedCongregations_().filter(c => !pend[c]),
    pending: Object.keys(pend).map(n => ({ name: n, due: Utilities.formatDate(new Date(pend[n]), TIMEZONE, 'EEE d MMM, HH:mm') }))
  };
}
 
/** Third check: a code sent to the project owner's email. */
function requestDeleteCode(name, token) {
  requireAdmin_(token);
  const cache = CacheService.getScriptCache(), sent = Number(cache.get('delsent') || 0);
  if (addedCongregations_().indexOf(name) < 0 || sent >= 3) return false;
  const code = String(parseInt(Utilities.getUuid().slice(0, 8), 16) % 1000000).padStart(6, '0');
  cache.put('delcode_' + sha_(name), sha_(code), 600);
  cache.put('delsent', String(sent + 1), 3600);
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Code to REMOVE congregation ' + name,
    'Code: ' + code + ' (valid 10 minutes). If you did not ask for this, change the admin password now.');
  return true;
}
 
function scheduleDeletion(name, phrase, password, code, emailCode, token) {
  requireAdmin_(token);
  const no = msg => ({ ok: false, msg: msg });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = props_(), cache = CacheService.getScriptCache(), pend = pendingDeletes_();
    if (addedCongregations_().indexOf(name) < 0 || pend[name]) return no('That congregation cannot be removed.');
    if (phrase !== 'DELETE ' + name) return no('Type DELETE ' + name + ' exactly.');
    const fails = Number(cache.get('admin_fail') || 0);
    if (fails >= 5) return no('Too many failed attempts. Wait 10 minutes.');
    const k = 'delcode_' + sha_(name);
    const ok = String(password) === p.getProperty('ADMIN_PASSWORD') && sha_(text_(emailCode)) === cache.get(k) &&
      /^\d{6}$/.test(text_(code)) && secondFactorOk_(code);
    if (!ok) {
      cache.put('admin_fail', String(fails + 1), 600);
      return no('Verification failed. Check all three and use a new authenticator code.');
    }
    cache.remove(k);
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'purgeCongregations')) {
      ScriptApp.newTrigger('purgeCongregations').timeBased().everyHours(1).create();
    }
    pend[name] = Date.now() + 24 * 3600000;
    p.setProperty('PENDING_DELETE', JSON.stringify(pend));
    setFormOpen_(name, false);
    alertOwner_('Congregation scheduled for removal: ' + name,
      name + ' is now inactive and will be removed in 24 hours. To stop this, sign in as admin and choose Keep. If this was not you, also change the admin password and run setupAdmin2FA().');
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}
 
function cancelDeletion(name, token) {
  requireAdmin_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const pend = pendingDeletes_();
    if (!pend[name]) return false;
    delete pend[name];
    props_().setProperty('PENDING_DELETE', JSON.stringify(pend));
    setFormOpen_(name, true);
    alertOwner_('Congregation kept: ' + name, 'The removal of ' + name + ' was cancelled.');
    return true;
  } finally {
    lock.releaseLock();
  }
}
 
/** Run by an hourly trigger. Only acts on removals whose 24 hours have passed. */
function purgeCongregations() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = props_(), pend = pendingDeletes_();
    Object.keys(pend).filter(n => pend[n] <= Date.now()).forEach(name => {
      const key = name.toUpperCase();
      try {
        ['DB_', 'FORM_ID_'].forEach(x => { const id = p.getProperty(x + key); if (id) DriveApp.getFileById(id).setTrashed(true); });
        const cal = calendarSpreadsheet_(false), sh = cal && cal.getSheetByName(EVENTS_SHEET);
        if (sh) for (let r = sh.getLastRow(); r > 1; r--) if (text_(sh.getRange(r, 9).getValue()) === name) sh.deleteRow(r);
        ['DB_', 'FORM_ID_', 'FORM_URL_', 'PROMO_YEAR_', 'PROMO_LAST_'].forEach(x => p.deleteProperty(x + key));
        p.setProperty('EXTRA_CONGREGATIONS', JSON.stringify(addedCongregations_().filter(c => c !== name)));
        delete pend[name];
        p.setProperty('PENDING_DELETE', JSON.stringify(pend));
        alertOwner_('Congregation removed: ' + name, 'Its sheet and form are in Drive trash for about 30 days.');
      } catch (e) { Logger.log('Removal of ' + name + ' failed, will retry: ' + e.message); }
    });
  } finally {
    lock.releaseLock();
  }
}
 
/* ============================================================
   REPORTS (CSV for one congregation)
   ============================================================ */
function getAttendanceReport(congregation, token) {
  requireAdmin_(token);
  const c = cong_(congregation);
  const sh = sheet_(c, 'Attendance');
  if (sh.getLastRow() < 2) return 'No data available.';
  const tz = db_(c).getSpreadsheetTimeZone() || TIMEZONE;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues()
    .filter(r => text_(r[1]))
    .map(r => [dateStr_(r[0], tz), r[1], r[2], r[3], r[4]].map(csv_).join(','));
  return ['Date,Learner,Class,Status,Logged at'].concat(rows).join('\n');
}
 
/** Admin: just the four dashboard numbers. The page no longer downloads every attendance row to count them. */
function getAttendanceSummary(congregation, token) {
  requireAdmin_(token);
  const c = cong_(congregation);
  const sh = sheet_(c, 'Attendance');
  if (sh.getLastRow() < 2) return { records: 0, present: 0, absent: 0 };
  let records = 0, present = 0, absent = 0;
  sh.getRange(2, 2, sh.getLastRow() - 1, 3).getValues().forEach(r => {          // columns B (learner) to D (status)
    if (!text_(r[0])) return;
    records++;
    const st = text_(r[2]);
    if (st === 'Present') present++; else if (st === 'Absent') absent++;
  });
  return { records: records, present: present, absent: absent };
}

/* ============================================================
   WEEKLY REPORTS, OFFERING RECORDS AND MINISTRY CALENDAR  (added)
 
   These sections only ADD functions and tabs. The existing behaviour is untouched.
   Existing installs need no manual step: the Offering tab and the calendar spreadsheet
   are created the first time they are used. (setupOfferingAndCalendar() can also be run
   once by hand to create them early.)
 
     Offering  tab   (one per congregation database)  Date | Class | Amount (KES) | Notes | Recorded by | Logged at
     Calendar file   "Church School Ministry — Calendar", tab "Events" (shared by both congregations)
   ============================================================ */
const OFFERING_SHEET = 'Offering';
const EVENTS_SHEET = 'Events';
const OFFERING_HEADERS = ['Date', 'Class', 'Amount (KES)', 'Notes', 'Recorded by', 'Logged at'];
const EVENT_HEADERS = ['ID', 'Date', 'End date', 'Start time', 'End time', 'Title', 'Venue', 'Details', 'For', 'Added on'];
const AUDIENCES = ['All', 'Kasarani', 'Joyvalley'].concat(addedCongregations_());                // who an event is for
const REPORT_RANGES = ['8w', '6m', 'year', 'all'];
 
/* ---------- date and class helpers ---------- */
function todayStr_() { return Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd'); }
 
/** Reads a yyyy-MM-dd string as a UTC date, or returns null if it is not a real calendar date. */
function parseYmd_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text_(s));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return (d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]) ? d : null;
}
function ymd_(d) { return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd'); }
function addDays_(d, n) { return new Date(d.getTime() + n * 86400000); }
 
/** Monday of the week that contains the date (weeks run Monday to Sunday, so a Sunday belongs to the week before it ends). */
function weekStart_(s) {
  const d = parseYmd_(s);
  return d ? ymd_(addDays_(d, -((d.getUTCDay() + 6) % 7))) : '';
}
 
/** "30 Nov – 6 Dec 2026" for the week that starts on the given Monday. */
function weekLabel_(monday) {
  const a = parseYmd_(monday), b = addDays_(a, 6);
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  const f = (d, withYear) => Utilities.formatDate(d, 'UTC', withYear ? 'd MMM yyyy' : 'd MMM');
  return f(a, !sameYear) + ' – ' + f(b, true);
}
 
/** First Monday to include for a report period. '' means no limit. */
function rangeStart_(range) {
  const today = todayStr_();
  switch (text_(range)) {
    case 'all': return '';
    case '6m': return weekStart_(ymd_(addDays_(parseYmd_(today), -182)));
    case 'year': return weekStart_(today.substring(0, 4) + '-01-01');
    default: return ymd_(addDays_(parseYmd_(weekStart_(today)), -49));   // this week and the 7 before it
  }
}
 
function timeStr_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz || TIMEZONE, 'HH:mm');
  const m = /^(\d{1,2}):(\d{2})$/.exec(text_(v));
  return (m && +m[1] < 24 && +m[2] < 60) ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}
 
/** Class names in the order of the register: the CLASSES list first, then cluster labels, then anything else. */
function allClassLabels_() {
  let out = CLASSES.slice();
  CONGREGATIONS.forEach(c => (CLUSTERS[c] || []).forEach(x => out.push(x.label)));
  return out;
}
function canonClass_(raw) {
  const k = normalize(raw);
  return allClassLabels_().find(x => normalize(x) === k) || text_(raw) || 'Unassigned';
}
function classRank_(label) {
  const i = allClassLabels_().findIndex(x => normalize(x) === normalize(label));
  return i < 0 ? 1000 : i;
}
function sortClasses_(arr) { return arr.slice().sort((a, b) => classRank_(a) - classRank_(b) || a.localeCompare(b)); }
 
/** A class (or Joyvalley cluster) this congregation can record an offering for; returns its canonical name or ''. */
function classLabelOk_(c, label) {
  const k = normalize(label);
  if (!k) return '';
  return CLASSES.concat((CLUSTERS[c] || []).map(x => x.label)).find(x => normalize(x) === k) || '';
}
 
/** csv_ plus protection against spreadsheet formulas: text that starts with = + - @ is shown as text in Excel. */
function csvq_(v) {
  const s = text_(v);
  return csv_(/^[=+\-@]/.test(s) ? "'" + s : s);
}
function money_(n) { return (Math.round(Number(n || 0) * 100) / 100).toFixed(2); }
 
/** The name of the signed-in teacher, remembered by validateTeacher so "Recorded by" cannot be faked from the page. */
function teacherName_(token) {
  const cache = CacheService.getScriptCache(), k = 'tname_' + text_(token);
  const v = cache.get(k);
  if (v) cache.put(k, v, 10800);
  return v || '';
}
 
/* ============================================================
   WEEKLY ATTENDANCE SUMMARY (admin) — children present per class per week
   A child counts as present for a week if they were marked Present on any day of that week,
   so a week with several sessions (for example Vacation Bible School) is not counted twice.
   ============================================================ */
function getWeeklyAttendance(congregation, range, token) {
  requireAdmin_(token);
  return weeklyAttendance_(cong_(congregation), range);
}

/** Looks up a child's gender by name and class, or by name alone once they have moved class. */
function genderLookup_(c) {
  const sh = sheet_(c, 'Learners'), byClass = {}, byName = {};
  const g = sh.getLastRow() > 1 ? genderCol_(sh) : -1;
  if (g >= 0) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues().forEach(r => {
    const n = text_(r[1]).toLowerCase(), v = text_(r[g]);
    if (!n || !v) return;
    byClass[n + '|' + normalize(r[2])] = v;
    byName[n] = byName[n] && byName[n] !== v ? '?' : v;
  });
  return (n, cl) => byClass[n + '|' + normalize(cl)] || byName[n] || '';
}

function weeklyAttendance_(c, range) {
  const genderOf = genderLookup_(c);
  const sh = sheet_(c, 'Attendance');
  const tz = db_(c).getSpreadsheetTimeZone() || TIMEZONE;
  const from = rangeStart_(range);
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues() : [];
 
  const agg = {};                                   // Monday -> class -> { p: {learner:1}, a: {learner:1} }
  rows.forEach(r => {
    const learner = text_(r[1]).toLowerCase();
    if (!learner) return;
    const date = dateStr_(r[0], tz);
    if (!parseYmd_(date)) return;
    const wk = weekStart_(date);
    if (from && wk < from) return;
    const cl = canonClass_(r[2]);
    if (!agg[wk]) agg[wk] = {};
    if (!agg[wk][cl]) agg[wk][cl] = { p: {}, a: {} };
    const slot = agg[wk][cl];
    (text_(r[3]).toLowerCase() === 'present' ? slot.p : slot.a)[learner] = 1;
  });
 
  const classSeen = {};
  const weeks = Object.keys(agg).sort().reverse().map(mon => {
    const cells = {};
    let present = 0, absent = 0;
    Object.keys(agg[mon]).forEach(cl => {
      const p = Object.keys(agg[mon][cl].p).length;
      const a = Object.keys(agg[mon][cl].a).filter(n => !agg[mon][cl].p[n]).length;
      const g = Object.keys(agg[mon][cl].p).map(n => genderOf(n, cl));
      const boys = g.filter(x => x === 'Boy').length, girls = g.filter(x => x === 'Girl').length;
      cells[cl] = { present: p, absent: a, total: p + a, boys: boys, girls: girls };
      present += p; absent += a; classSeen[cl] = 1;
    });
    return { start: mon, label: weekLabel_(mon), cells: cells, present: present, absent: absent, total: present + absent };
  });
 
  const classes = sortClasses_(Object.keys(classSeen));
  const averages = {};
  classes.forEach(cl => {
    const have = weeks.filter(w => w.cells[cl]);
    averages[cl] = have.length ? Math.round(have.reduce((s, w) => s + w.cells[cl].present, 0) / have.length * 10) / 10 : 0;
  });
  const avgTotal = weeks.length ? Math.round(weeks.reduce((s, w) => s + w.present, 0) / weeks.length * 10) / 10 : 0;
 
  // CSV (oldest week first): one line per week per class
  const lines = ['Week starts (Mon),Week ends (Sun),Class,Present,Absent,Registered,Attendance rate'];
  weeks.slice().reverse().forEach(w => {
    const end = ymd_(addDays_(parseYmd_(w.start), 6));
    classes.forEach(cl => {
      const x = w.cells[cl];
      if (x) lines.push([w.start, end, csvq_(cl), x.present, x.absent, x.total,
        x.total ? Math.round(x.present / x.total * 100) + '%' : ''].join(','));
    });
  });
  return { congregation: c, range: REPORT_RANGES.indexOf(range) >= 0 ? range : '8w', classes: classes, weeks: weeks,
           averages: averages, avgTotal: avgTotal, csv: weeks.length ? lines.join('\n') : '' };
}
 
/* ============================================================
   OFFERING (teacher records it, admin reads the report)
   One row per class per date: saving the same class and date again updates the row.
   Joyvalley clusters (e.g. "Grade 1-3") share one offering because they share one register.
   ============================================================ */
function ensureOfferingSheet_(ss) {
  let sh = ss.getSheetByName(OFFERING_SHEET);
  if (!sh) {
    sh = ss.insertSheet(OFFERING_SHEET);
    styleHeader_(sh, OFFERING_HEADERS);
    sh.getRange('A:B').setNumberFormat('@');                     // dates as yyyy-mm-dd text, like Attendance
    sh.getRange('D:F').setNumberFormat('@');
    sh.getRange('C2:C').setNumberFormat('#,##0.00');
  }
  return sh;
}
 
/** Teacher: save (or update) this class's offering for one date. */
function saveOffering(entry, congregation, token) {
  const c = cong_(congregation);
  requireTeacher_(token, c);
  entry = entry || {};
  const date = text_(entry.date);
  const d = parseYmd_(date);
  if (!d) throw new Error('Choose a valid date.');
  if (d.getTime() > addDays_(parseYmd_(todayStr_()), 7).getTime()) throw new Error('That date is too far ahead.');
  const className = classLabelOk_(c, entry.className);
  if (!className) throw new Error('Unknown class.');
  if (text_(entry.amount) === '') throw new Error('Enter the offering amount.');
  const raw = Number(String(entry.amount).replace(/,/g, ''));
  if (!isFinite(raw) || raw < 0 || raw > 10000000) throw new Error('Enter an amount between 0 and 10,000,000.');
  const amount = Math.round(raw * 100) / 100;
  const note = sanitizeInput(entry.note).substring(0, 200);
 
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ensureOfferingSheet_(db_(c));
    const tz = db_(c).getSpreadsheetTimeZone() || TIMEZONE;
    const last = sh.getLastRow();
    const key = date + '|' + normalize(className);
    let row = 0;
    if (last > 1) {
      const keys = sh.getRange(2, 1, last - 1, 2).getValues();
      for (let i = 0; i < keys.length; i++) {
        if (dateStr_(keys[i][0], tz) + '|' + normalize(keys[i][1]) === key) { row = i + 2; break; }
      }
    }
    const rec = [date, className, amount, note, teacherName_(token), Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm')];
    sh.getRange(row || last + 1, 1, 1, 6).setValues([rec]);
    return { updated: !!row, date: date, className: className, amount: amount };
  } finally {
    lock.releaseLock();
  }
}
 
/** Teacher: the most recent offerings recorded for one class (newest first). */
function getOfferingHistory(className, congregation, token) {
  const c = cong_(congregation);
  requireTeacher_(token, c);
  const label = classLabelOk_(c, className);
  if (!label) throw new Error('Unknown class.');
  const sh = db_(c).getSheetByName(OFFERING_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const tz = db_(c).getSpreadsheetTimeZone() || TIMEZONE;
  const k = normalize(label);
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues()
    .filter(r => normalize(r[1]) === k && text_(r[2]) !== '' && isFinite(Number(r[2])))
    .map(r => ({ date: dateStr_(r[0], tz), amount: Number(r[2]), note: text_(r[3]), by: text_(r[4]) }))
    .filter(r => parseYmd_(r.date))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12);
}
 
/** Admin: offering per class per week for one congregation. */
function getOfferingReport(congregation, range, token) {
  requireAdmin_(token);
  return offeringReport_(cong_(congregation), range);
}

function offeringReport_(c, range) {
  const sh = db_(c).getSheetByName(OFFERING_SHEET);
  const tz = db_(c).getSpreadsheetTimeZone() || TIMEZONE;
  const from = rangeStart_(range);
 
  const recs = [];
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(r => {
      const date = dateStr_(r[0], tz);
      if (!parseYmd_(date) || !text_(r[1]) || text_(r[2]) === '' || !isFinite(Number(r[2]))) return;
      const wk = weekStart_(date);
      if (from && wk < from) return;
      recs.push({ date: date, week: wk, cls: canonClass_(r[1]), amount: Number(r[2]), note: text_(r[3]), by: text_(r[4]) });
    });
  }
 
  const byWeek = {}, classTotals = {};
  let grand = 0;
  recs.forEach(r => {
    const w = (byWeek[r.week] = byWeek[r.week] || {});
    w[r.cls] = (w[r.cls] || 0) + r.amount;
    classTotals[r.cls] = (classTotals[r.cls] || 0) + r.amount;
    grand += r.amount;
  });
  const classes = sortClasses_(Object.keys(classTotals));
  const weeks = Object.keys(byWeek).sort().reverse().map(mon => {
    const cells = {};
    let total = 0;
    Object.keys(byWeek[mon]).forEach(cl => { cells[cl] = Math.round(byWeek[mon][cl] * 100) / 100; total += byWeek[mon][cl]; });
    return { start: mon, label: weekLabel_(mon), cells: cells, total: Math.round(total * 100) / 100 };
  });
  classes.forEach(cl => classTotals[cl] = Math.round(classTotals[cl] * 100) / 100);
  grand = Math.round(grand * 100) / 100;
 
  // CSV 1: the weekly report (oldest week first) with totals
  const weekly = [['Week'].concat(classes.map(csvq_), ['Total']).join(',')];
  weeks.slice().reverse().forEach(w => weekly.push([csv_(w.label)].concat(classes.map(cl => w.cells[cl] != null ? money_(w.cells[cl]) : ''), [money_(w.total)]).join(',')));
  weekly.push(['Total'].concat(classes.map(cl => money_(classTotals[cl])), [money_(grand)]).join(','));
 
  // CSV 2: every record
  const detail = ['Date,Week (Mon-Sun),Class,Amount (KES),Notes,Recorded by'];
  recs.slice().sort((a, b) => a.date.localeCompare(b.date) || classRank_(a.cls) - classRank_(b.cls)).forEach(r =>
    detail.push([r.date, csv_(weekLabel_(r.week)), csvq_(r.cls), money_(r.amount), csvq_(r.note), csvq_(r.by)].join(',')));
 
  return { congregation: c, range: REPORT_RANGES.indexOf(range) >= 0 ? range : '8w', classes: classes, weeks: weeks,
           classTotals: classTotals, grand: grand, weeksRecorded: weeks.length, entries: recs.length,
           average: weeks.length ? Math.round(grand / weeks.length * 100) / 100 : 0,
           csvWeekly: weeks.length ? weekly.join('\n') : '', csvRecords: recs.length ? detail.join('\n') : '' };
}
 
/* ============================================================
   OFFICE (department leadership) AND GENDER REPORTS
   ============================================================ */
/** Teacher with Office access: children present and offering, week by week. */
function getOfficeReport(congregation, range, token) {
  const c = cong_(congregation);
  requireOffice_(token, c);
  const att = weeklyAttendance_(c, range), off = offeringReport_(c, range), weeks = {};
  const week = (start, label) => weeks[start] || (weeks[start] = { start: start, label: label, present: 0, boys: 0, girls: 0, offering: 0, classes: {} });
  const row = (w, cl) => { const k = classEntry_(c, cl).rawClass; return w.classes[k] || (w.classes[k] = { name: k, present: 0, offering: 0 }); };
  att.weeks.forEach(a => {
    const w = week(a.start, a.label);
    Object.keys(a.cells).forEach(cl => {
      const x = a.cells[cl];
      w.present += x.present; w.boys += x.boys; w.girls += x.girls; row(w, cl).present += x.present;
    });
  });
  off.weeks.forEach(o => {
    const w = week(o.start, o.label);
    w.offering = o.total;
    Object.keys(o.cells).forEach(cl => { row(w, cl).offering += o.cells[cl]; });
  });
  return Object.keys(weeks).sort().reverse().map(k => {
    const w = weeks[k];
    w.classes = sortClasses_(Object.keys(w.classes)).map(n => w.classes[n]);
    return w;
  });
}

/** Admin: attendance and enrolment for boys, girls, or both. */
function getGenderReport(congregation, range, gender, token) {
  requireAdmin_(token);
  const c = cong_(congregation), only = gender === 'Boy' || gender === 'Girl' ? gender : '';
  const att = weeklyAttendance_(c, range);
  const head = only ? [only + 's present'] : ['Boys', 'Girls', 'Not recorded', 'Total present'];
  const pick = x => {
    const boys = x.boys, girls = x.girls, present = x.present;
    return only ? [only === 'Boy' ? boys : girls] : [boys, girls, present - boys - girls, present];
  };
  const weeks = att.weeks.map(w => {
    const sum = { boys: 0, girls: 0, present: w.present };
    Object.keys(w.cells).forEach(cl => { sum.boys += w.cells[cl].boys; sum.girls += w.cells[cl].girls; });
    return { label: w.label, values: pick(sum) };
  });
  const lines = [['Week', 'Class'].concat(head).join(',')];
  att.weeks.slice().reverse().forEach(w => att.classes.forEach(cl => {
    if (w.cells[cl]) lines.push([csv_(w.label), csvq_(cl)].concat(pick(w.cells[cl])).join(','));
  }));

  const sh = sheet_(c, 'Learners'), counts = { Boy: 0, Girl: 0, none: 0 };
  const kids = ['Learner,Class,Gender,Parent or guardian,Phone'];
  if (sh.getLastRow() > 1) {
    const g = genderCol_(sh);
    sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(6, sh.getLastColumn())).getValues().forEach(r => {
      if (!text_(r[1]) || text_(r[5]).toLowerCase() === 'no') return;
      const v = g < 0 ? '' : text_(r[g]);
      counts[v === 'Boy' || v === 'Girl' ? v : 'none']++;
      if (!only || v === only) kids.push([r[1], r[2], v, r[3], r[4]].map(csvq_).join(','));
    });
  }
  return { head: head, weeks: weeks, counts: counts, csvAttendance: weeks.length ? lines.join('\n') : '',
           csvChildren: kids.length > 1 ? kids.join('\n') : '' };
}

/* ============================================================
   OFFERING: THE ADMIN CAN FIND AND DELETE AN ERRONEOUS RECORD
   Deleting removes the row from the Offering tab (so reports and totals update) and keeps a copy,
   with the time it was deleted, in an "Offering Deleted" tab so nothing is ever lost for good.
   ============================================================ */
const OFFERING_DELETED_SHEET = 'Offering Deleted';
const OFFERING_DELETED_HEADERS = OFFERING_HEADERS.concat(['Deleted at']);
 
function ensureOfferingDeletedSheet_(ss) {
  let sh = ss.getSheetByName(OFFERING_DELETED_SHEET);
  if (!sh) {
    sh = ss.insertSheet(OFFERING_DELETED_SHEET);
    styleHeader_(sh, OFFERING_DELETED_HEADERS);
    sh.getRange('A:B').setNumberFormat('@');
    sh.getRange('D:G').setNumberFormat('@');
  }
  return sh;
}
 
/** Admin: the individual offering rows for the period, newest first. Rows the report cannot read (no date, class or amount) are always listed, so they can be removed. */
function getOfferingRecords(congregation, range, token) {
  requireAdmin_(token);
  const c = cong_(congregation), ss = db_(c), sh = ss.getSheetByName(OFFERING_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const tz = ss.getSpreadsheetTimeZone() || TIMEZONE, from = rangeStart_(range), out = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach((r, i) => {
    if (!text_(r[0]) && !text_(r[1]) && text_(r[2]) === '' && !text_(r[3])) return;          // completely blank row
    const date = dateStr_(r[0], tz);
    const valid = !!parseYmd_(date) && !!text_(r[1]) && text_(r[2]) !== '' && isFinite(Number(r[2]));
    if (valid && from && weekStart_(date) < from) return;
    out.push({ row: i + 2, date: date, cls: text_(r[1]), amount: valid ? Number(r[2]) : text_(r[2]), note: text_(r[3]),
               by: text_(r[4]), valid: valid });
  });
  out.sort((a, b) => (a.valid === b.valid ? b.date.localeCompare(a.date) : (a.valid ? 1 : -1)));   // unreadable rows first
  return out.slice(0, 300);
}
 
/** Admin: deletes one offering record. Returns false when the record has already changed or gone (the list should be refreshed). */
function deleteOfferingRecord(congregation, rec, token) {
  requireAdmin_(token);
  const c = cong_(congregation);
  rec = rec || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = db_(c), sh = ss.getSheetByName(OFFERING_SHEET), tz = ss.getSpreadsheetTimeZone() || TIMEZONE;
    if (!sh || sh.getLastRow() < 2) return false;
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();
    const same = r => dateStr_(r[0], tz) === text_(rec.date) && normalize(r[1]) === normalize(rec.cls) &&
                      text_(r[2]) === text_(rec.amount) && text_(r[3]) === text_(rec.note);
    const hint = Number(rec.row) - 2;
    const idx = (hint >= 0 && hint < rows.length && same(rows[hint])) ? hint : rows.findIndex(same);   // the row may have moved
    if (idx < 0) return false;
    const copy = rows[idx].map(v => v instanceof Date ? tsStr_(v, tz) : v);
    copy.push(Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm'));
    const archive = ensureOfferingDeletedSheet_(ss);
    archive.getRange(archive.getLastRow() + 1, 1, 1, copy.length).setValues([copy]);      // the copy is saved first
    sh.deleteRow(idx + 2);
    return true;
  } finally {
    lock.releaseLock();
  }
}
 
/* ============================================================
   MINISTRY CALENDAR
   Events live in their own spreadsheet. Everyone can read them; only the admin changes them.
   ============================================================ */
let calCache_ = null;
function calendarSpreadsheet_(create) {
  if (calCache_) return calCache_;
  const p = props_();
  const id = p.getProperty('DB_CALENDAR');
  if (id) {
    try { calCache_ = SpreadsheetApp.openById(id); return calCache_; }
    catch (e) { throw new Error('The calendar spreadsheet could not be opened. Check that it still exists in Google Drive.'); }
  }
  if (!create) return null;
  const ss = SpreadsheetApp.create('Church School Ministry — Calendar');
  ss.setSpreadsheetTimeZone(TIMEZONE);
  p.setProperty('DB_CALENDAR', ss.getId());
  calCache_ = ss;
  return ss;
}
 
function ensureCalendarSheet_() {
  const ss = calendarSpreadsheet_(true);
  let sh = ss.getSheetByName(EVENTS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(EVENTS_SHEET);
    styleHeader_(sh, EVENT_HEADERS);
    sh.getRange('A:J').setNumberFormat('@');                     // keeps dates and times such as 09:00 as typed
    sh.setColumnWidth(8, 320);
    const blank = ss.getSheetByName('Sheet1');
    if (blank && ss.getSheets().length > 1) ss.deleteSheet(blank);
  }
  return sh;
}
 
/** Optional one-off helper: creates the Offering tabs and the calendar spreadsheet now. */
function setupOfferingAndCalendar() {
  ownerOnly_();
  CONGREGATIONS.forEach(c => ensureOfferingSheet_(db_(c)));
  ensureCalendarSheet_();
  ensureUpdatesSheet_(false);
  Logger.log('Calendar spreadsheet: ' + calendarSpreadsheet_(true).getUrl());
}
 
function eventsOf_() {
  const ss = calendarSpreadsheet_(false);
  const sh = ss && ss.getSheetByName(EVENTS_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  const tz = ss.getSpreadsheetTimeZone() || TIMEZONE;
  return sh.getRange(2, 1, sh.getLastRow() - 1, 10).getValues().map((r, i) => ({
    id: text_(r[0]), date: dateStr_(r[1], tz), endDate: dateStr_(r[2], tz),
    startTime: timeStr_(r[3], tz), endTime: timeStr_(r[4], tz),
    title: text_(r[5]), venue: text_(r[6]), details: text_(r[7]),
    audience: AUDIENCES.find(a => a.toLowerCase() === text_(r[8]).toLowerCase()) || 'All',
    added: dateStr_(r[9], tz),
    row: i + 2
  })).filter(e => e.id && e.title && parseYmd_(e.date));
}
 
/** Public: every event from the last year onwards, oldest first.
 *  isNew is true for events added in the last 7 days; the Updates tab uses it to flag them.
 *  The raw list is cached; "today" and "new" are worked out fresh on every call. */
function getCalendarEvents() {
  const today = todayStr_();
  const cutoff = ymd_(addDays_(parseYmd_(today), -365));
  const newSince = ymd_(addDays_(parseYmd_(today), -7));
  let all = cacheGetJson_(CK_EVENTS_);
  if (!all) { all = eventsOf_(); cachePutJson_(CK_EVENTS_, all); }
  const events = all
    .filter(e => (e.endDate && parseYmd_(e.endDate) ? e.endDate : e.date) >= cutoff)
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
    .slice(0, 600)
    .map(e => ({ id: e.id, date: e.date, endDate: parseYmd_(e.endDate) ? e.endDate : '', startTime: e.startTime,
                 endTime: e.endTime, title: e.title, venue: e.venue, details: e.details, audience: e.audience,
                 added: e.added, isNew: !!e.added && e.added >= newSince }));
  return { events: events, today: today };
}

/** Admin: adds an event, or updates it when entry.id names an existing one. */
function saveCalendarEvent(entry, token) {
  requireAdmin_(token);
  entry = entry || {};
  const title = sanitizeInput(entry.title).substring(0, 120);
  const date = text_(entry.date), endDate = text_(entry.endDate);
  if (!title) throw new Error('Enter the event title.');
  if (!parseYmd_(date)) throw new Error('Choose the event date.');
  if (endDate && (!parseYmd_(endDate) || endDate < date)) throw new Error('The end date must be on or after the start date.');
  const st = timeStr_(entry.startTime), et = timeStr_(entry.endTime);
  if ((text_(entry.startTime) && !st) || (text_(entry.endTime) && !et)) throw new Error('Times must look like 09:30.');
  if (et && !st) throw new Error('Add a start time as well as an end time.');
  if (st && et && (!endDate || endDate === date) && et < st) throw new Error('The end time must be after the start time.');
  const audience = AUDIENCES.find(a => a.toLowerCase() === text_(entry.audience).toLowerCase()) || 'All';
  const venue = sanitizeInput(entry.venue).substring(0, 120);
  const details = sanitizeInput(entry.details);
 
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ensureCalendarSheet_();
    const id = text_(entry.id);
    let row = 0;
    if (id) {
      const found = eventsOf_().find(e => e.id === id);
      if (!found) throw new Error('That event no longer exists. Refresh the list.');
      row = found.row;
    }
    const added = row ? text_(sh.getRange(row, 10).getValue()) : todayStr_();
    const newId = row ? id : 'ev' + Utilities.getUuid().replace(/-/g, '').substring(0, 10);
    sh.getRange(row || sh.getLastRow() + 1, 1, 1, 10)
      .setValues([[newId, date, endDate, st, et, title, venue, details, audience, added]]);
    cacheDrop_(CK_EVENTS_);
    return { id: newId, updated: !!row };
  } finally {
    lock.releaseLock();
  }
}
 
/** Admin: removes an event. */
function deleteCalendarEvent(id, token) {
  requireAdmin_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = calendarSpreadsheet_(false);
    const sh = ss && ss.getSheetByName(EVENTS_SHEET);
    const found = sh && eventsOf_().find(e => e.id === text_(id));
    if (!found) return false;
    sh.deleteRow(found.row);
    cacheDrop_(CK_EVENTS_);
    return true;
  } finally {
    lock.releaseLock();
  }
}
 
/* ============================================================
   LIVE CALENDAR FEED (subscribe once; the calendar then updates by itself)
   The web app answers  <web app URL>?ics=1  with an iCalendar feed of the ministry calendar.
     ?ics=1                    every event
     ?ics=1&for=Kasarani       events for All + Kasarani   (same for Joyvalley)
   The deployment must be "Anyone" (not "Anyone with a Google account") or Google Calendar cannot read the feed.
   Calendar apps refresh subscribed feeds on their own schedule (Google: every few hours up to about a day).
   ============================================================ */
function utf8Len_(ch) { const c = ch.codePointAt(0); return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; }
function icsEsc_(s) { return String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n'); }
/** Lines may not be longer than 75 bytes; longer ones continue on the next line after a single space. */
function icsFold_(line) {
  let bytes = 0;
  for (const ch of line) bytes += utf8Len_(ch);
  if (bytes <= 75) return line;
  const out = [];
  let cur = '', len = 0;
  for (const ch of line) {
    const b = utf8Len_(ch);
    if (len + b > 75) { out.push(cur); cur = ' ' + ch; len = 1 + b; } else { cur += ch; len += b; }
  }
  out.push(cur);
  return out.join('\r\n');
}
function plusMin_(d, t, mins) {
  const p = t.split(':').map(Number);
  let x = p[0] * 60 + p[1] + mins, add = 0;
  while (x >= 1440) { x -= 1440; add++; }
  return { d: ymd_(addDays_(parseYmd_(d), add)), t: ('0' + Math.floor(x / 60)).slice(-2) + ':' + ('0' + (x % 60)).slice(-2) };
}
function icsEvent_(e, stamp) {
  const d8 = s => s.replace(/-/g, ''), t6 = t => t.replace(':', '') + '00';
  const L = ['BEGIN:VEVENT', 'UID:' + e.id + '@churchschool.pcea-kasarani-west', 'DTSTAMP:' + stamp];
  const endDate = parseYmd_(e.endDate) ? e.endDate : '';
  const last = endDate && endDate > e.date ? endDate : e.date;
  const days = Math.round((parseYmd_(last).getTime() - parseYmd_(e.date).getTime()) / 86400000) + 1;
  if (e.startTime) {
    const end = e.endTime && e.endTime > e.startTime ? { d: e.date, t: e.endTime } : plusMin_(e.date, e.startTime, 60);   // no end time: one hour
    L.push('DTSTART;TZID=Africa/Nairobi:' + d8(e.date) + 'T' + t6(e.startTime), 'DTEND;TZID=Africa/Nairobi:' + d8(end.d) + 'T' + t6(end.t));
    if (days > 1) L.push('RRULE:FREQ=DAILY;COUNT=' + days);                                                                 // same hours each day
  } else {
    L.push('DTSTART;VALUE=DATE:' + d8(e.date), 'DTEND;VALUE=DATE:' + d8(ymd_(addDays_(parseYmd_(last), 1))));               // all-day (end day is exclusive)
  }
  L.push('SUMMARY:' + icsEsc_(e.title));
  if (e.venue) L.push('LOCATION:' + icsEsc_(e.venue));
  const desc = [e.details, e.audience && e.audience !== 'All' ? 'For: ' + e.audience + ' congregation' : ''].filter(Boolean).join('\n');
  if (desc) L.push('DESCRIPTION:' + icsEsc_(desc));
  L.push('STATUS:CONFIRMED', 'END:VEVENT');
  return L;
}
function icsCalendar_(list, name) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PCEA Kasarani West//Church School Ministry//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsEsc_(name), 'X-WR-TIMEZONE:Africa/Nairobi', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
    'BEGIN:VTIMEZONE', 'TZID:Africa/Nairobi', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0300', 'TZOFFSETTO:+0300', 'TZNAME:EAT', 'END:STANDARD', 'END:VTIMEZONE'];
  list.forEach(e => icsEvent_(e, stamp).forEach(l => L.push(l)));
  L.push('END:VCALENDAR');
  return L.map(icsFold_).join('\r\n') + '\r\n';
}
 
/** Called first thing by doGet: answers ?ics=1 requests with the feed, or returns null for a normal page view. */
function calendarFeedResponse_(e) {
  const p = e && e.parameter;
  if (!p || !p.ics) return null;
  let text;
  try {
    const aud = CONGREGATIONS.find(c => c.toLowerCase() === text_(p['for']).toLowerCase()) || '';
    const cutoff = ymd_(addDays_(parseYmd_(todayStr_()), -365));
    const list = eventsOf_()
      .filter(ev => (parseYmd_(ev.endDate) ? ev.endDate : ev.date) >= cutoff && (!aud || ev.audience === 'All' || ev.audience === aud))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
      .slice(0, 600);
    text = icsCalendar_(list, 'Church School Ministry' + (aud ? ' — ' + aud : ''));
  } catch (err) {
    return ContentService.createTextOutput('The calendar feed is not available right now.');
  }
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.ICAL);
}
 
/** Public: the subscription links shown on the Calendar page. */
function getCalendarFeedLinks() {
  let base = '';
  try { base = ScriptApp.getService().getUrl() || ''; } catch (err) { base = ''; }
  if (!base) base = text_(props_().getProperty('WEB_APP_URL'));       // optional manual override (Project Settings > Script properties)
  if (!base) return { links: [], dev: false };
  const mk = (label, aud) => {
    const url = base + '?ics=1' + (aud ? '&for=' + aud : '');
    const web = url.replace(/^https:/, 'webcal:');
    return { label: label, url: url, google: 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(web) };
  };
  return { links: [mk('All events', '')].concat(CONGREGATIONS.map(c => mk(c, c))), dev: /\/dev$/.test(base) };
}
 
/* ============================================================
   YEARLY PROMOTION (added)
   Every new calendar year, each ACTIVE child moves up one class:
       Playgroup > PP1 > PP2 > Grade 1 > ... > Grade 8 > Grade 9
   Children already in Grade 9 are deactivated (Active = No) and marked "Graduated". They stay in the
   Learners tab and in the attendance history, so they can still be looked up later.
 
   Safeguards
     - It is OFF until the admin turns it on (Admin page > Yearly promotion, or run setupPromotion()).
     - It runs at most once per year per congregation, whatever happens to the schedule.
     - Children who left earlier (Active = No) are never touched. Teachers keep their classes.
     - Children enrolled since 1 January of the new year are not moved (they were enrolled into the new year's class).
     - Every change is written to a "Promotions" tab, and the last promotion can be undone from the Admin page.
   Old attendance and offering records keep the class names they were saved with.
   ============================================================ */
const PROMOTIONS_SHEET = 'Promotions';
const PROMOTION_HEADERS = ['Run ID', 'Date', 'Year', 'Mode', 'Learner', 'Enrolled', 'From class', 'To class', 'Result', 'Old active', 'Old note', 'Undone'];
 
function currentYear_() { return Number(Utilities.formatDate(new Date(), TIMEZONE, 'yyyy')); }
function classIndex_(raw) { const k = normalize(raw); return k ? CLASSES.findIndex(x => normalize(x) === k) : -1; }
function tsStr_(v, tz) { return v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd HH:mm:ss') : text_(v); }
function promotionTriggers_() { return ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'runYearlyPromotion'); }
function promoLast_(c) { try { return JSON.parse(props_().getProperty('PROMO_LAST_' + c.toUpperCase()) || 'null'); } catch (e) { return null; } }
 
/** A promotion done in the second half of the year is treated as the coming year's, so the 1 January run does not repeat it. */
function promotionYearFor_() {
  const now = new Date();
  return currentYear_() + (Number(Utilities.formatDate(now, TIMEZONE, 'M')) >= 7 ? 1 : 0);
}
 
/** Works out what a promotion would do, without changing anything. */
function planPromotion_(c, year) {
  const ss = db_(c), sh = ss.getSheetByName('Learners'), tz = ss.getSpreadsheetTimeZone() || TIMEZONE;
  const plan = { c: c, year: year, tz: tz, sh: sh, data: [], changes: [], promote: 0, graduate: 0, unknown: 0, newer: 0 };
  if (!sh || sh.getLastRow() < 2) return plan;
  const raw = sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(7, sh.getMaxColumns())).getValues();
  plan.data = raw.map(r => { while (r.length < 7) r.push(''); return r; });
  const today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  plan.data.forEach((r, i) => {
    if (!text_(r[1]) || text_(r[5]).toLowerCase() === 'no') return;                      // blank row, or already inactive
    const enrolled = tsStr_(r[0], tz);
    if (/^\d{4}-\d{2}-\d{2}/.test(enrolled) && enrolled.substring(0, 10) >= year + '-01-01') { plan.newer++; return; }
    const idx = classIndex_(r[2]);
    const ch = { i: i, name: text_(r[1]), enrolled: enrolled, from: text_(r[2]), to: '', result: '', oldActive: text_(r[5]), oldNote: text_(r[6]) };
    if (idx < 0) { ch.result = 'Skipped (class not recognised)'; plan.unknown++; }
    else if (idx === CLASSES.length - 1) {
      ch.to = 'Graduated'; ch.result = 'Graduated'; plan.graduate++;
      ch.newActive = 'No'; ch.newNote = 'Graduated from ' + CLASSES[idx] + ' on ' + today;
    } else {
      ch.to = CLASSES[idx + 1]; ch.result = 'Promoted'; plan.promote++;
      ch.newClass = CLASSES[idx + 1]; ch.newActive = ch.oldActive; ch.newNote = 'Moved up from ' + CLASSES[idx] + ' on ' + today;
    }
    plan.changes.push(ch);
  });
  return plan;
}
 
function ensureLearnerNoteColumn_(sh) {
  if (sh.getMaxColumns() < 7) sh.insertColumnsAfter(sh.getMaxColumns(), 7 - sh.getMaxColumns());
  if (!text_(sh.getRange(1, 7).getValue()))
    sh.getRange(1, 7).setValue('Promotion note').setFontWeight('bold').setBackground('#381488').setFontColor('#ffffff');
}
function ensurePromotionLog_(ss) {
  let log = ss.getSheetByName(PROMOTIONS_SHEET);
  if (!log) {
    log = ss.insertSheet(PROMOTIONS_SHEET);
    styleHeader_(log, PROMOTION_HEADERS);
    log.getRange('A:L').setNumberFormat('@');
  }
  return log;
}
 
/** Does the promotion for one congregation and records it. */
function runPromotion_(c, year, mode) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (mode === 'auto' && Number(props_().getProperty('PROMO_YEAR_' + c.toUpperCase()) || 0) >= year) return null;   // already done for this year
    const plan = planPromotion_(c, year);
    const now = new Date();
    const when = Utilities.formatDate(now, plan.tz, 'yyyy-MM-dd HH:mm');
    const runId = Utilities.formatDate(now, plan.tz, 'yyyyMMdd-HHmmss') + '-' + mode;
    if (plan.sh && plan.changes.length) {
      const log = ensurePromotionLog_(db_(c));                       // the log is written first, so an undo is always possible
      const rows = plan.changes.map(ch => [runId, when, String(year), mode, ch.name, ch.enrolled, ch.from, ch.to, ch.result, ch.oldActive, ch.oldNote, '']);
      log.getRange(log.getLastRow() + 1, 1, rows.length, PROMOTION_HEADERS.length).setValues(rows);
      if (plan.promote + plan.graduate) {
        ensureLearnerNoteColumn_(plan.sh);
        plan.changes.forEach(ch => {
          if (ch.result === 'Skipped (class not recognised)') return;
          const r = plan.data[ch.i];
          if (ch.newClass) r[2] = ch.newClass;
          r[5] = ch.newActive; r[6] = ch.newNote;
        });
        const n = plan.data.length;
        plan.sh.getRange(2, 3, n, 1).setValues(plan.data.map(r => [r[2]]));
        plan.sh.getRange(2, 6, n, 2).setValues(plan.data.map(r => [r[5], r[6]]));
      }
    }
    const summary = { runId: runId, mode: mode, year: year, at: when, moved: plan.promote, graduated: plan.graduate,
                      skipped: plan.unknown, newer: plan.newer, undone: false };
    props_().setProperty('PROMO_LAST_' + c.toUpperCase(), JSON.stringify(summary));
    props_().setProperty('PROMO_YEAR_' + c.toUpperCase(), String(year));
    return summary;
  } finally {
    lock.releaseLock();
  }
}
 
/** Runs the yearly promotion for every congregation that has not yet been promoted in this calendar year.
 *  Safe to call as often as you like: it does nothing unless automatic promotion is on and a new year has started.
 *  It is called by the nightly trigger AND whenever the web app is opened, so promotion still happens even if
 *  Google has not allowed the nightly trigger to be created. */
function autoPromoteIfDue_() {
  const p = props_();
  if (p.getProperty('PROMO_AUTO') !== 'on') return;
  const year = currentYear_();
  CONGREGATIONS.forEach(c => {
    try {
      const key = 'PROMO_YEAR_' + c.toUpperCase(), done = Number(p.getProperty(key) || 0);
      if (!done) p.setProperty(key, String(year));                   // first run: start counting from this year
      else if (year > done) runPromotion_(c, year, 'auto');
    } catch (err) { Logger.log('Promotion failed for ' + c + ': ' + err.message); }
  });
}
 
/** The nightly trigger calls this. */
function runYearlyPromotion() { autoPromoteIfDue_(); }
 
/** Reads the trigger list without ever throwing (reading it needs the same permission as creating one). */
function promotionTriggerState_() {
  try { return { count: promotionTriggers_().length, error: '' }; }
  catch (err) { return { count: 0, error: String((err && err.message) || err) }; }
}
 
/** Creates the nightly trigger if it is missing. Never throws: it returns Google's real error message instead. */
function ensurePromotionTrigger_() {
  try {
    if (!promotionTriggers_().length)
      ScriptApp.newTrigger('runYearlyPromotion').timeBased().everyDays(1).atHour(1).inTimezone(TIMEZONE).create();
    return { ok: true, error: '' };
  } catch (err) {
    const msg = String((err && err.message) || err);
    Logger.log('Could not create the yearly trigger. Google said: ' + msg);
    return { ok: false, error: msg };
  }
}
 
/** Plain-language fix for the real error message. */
function promotionFixSteps_(msg) {
  const m = String(msg || '');
  if (/not sufficient|required permissions|script\.scriptapp/i.test(m))
    return 'Cause: this project\'s permission list (oauthScopes in appsscript.json) does not include "https://www.googleapis.com/auth/script.scriptapp". ' +
           'Open Project Settings, tick "Show appsscript.json manifest file in editor", open appsscript.json and add that line inside "oauthScopes". ' +
           'Then run setupPromotion again, approve the permissions, and deploy a New version.';
  if (/authori[sz]|permission|access|not allowed/i.test(m))
    return 'Cause: Google has not been given permission to schedule triggers. Run setupPromotion once from the script editor, approve every permission, ' +
           'then Deploy > Manage deployments > Edit > New version > Deploy.';
  if (/too many|limit|quota/i.test(m))
    return 'Cause: the trigger limit has been reached. Open Triggers (clock icon in the editor) and delete old unused triggers, then run setupPromotion again.';
  return 'Open Executions in the Apps Script editor for the full error, then run setupPromotion again.';
}
 
/** Turns automatic promotion on or off. Turning it on always works; the nightly trigger is a bonus that is reported, not required. */
function setPromotionAutoCore_(on) {
  const p = props_(), year = currentYear_();
  if (!on) {
    let error = '';
    try { promotionTriggers_().forEach(t => ScriptApp.deleteTrigger(t)); }
    catch (err) { error = String((err && err.message) || err); Logger.log('Could not remove the trigger: ' + error); }
    p.setProperty('PROMO_AUTO', 'off');
    p.deleteProperty('PROMO_TRIGGER_ERROR');
    return { auto: false, scheduled: false, error: error };
  }
  CONGREGATIONS.forEach(c => { const k = 'PROMO_YEAR_' + c.toUpperCase(); if (!p.getProperty(k)) p.setProperty(k, String(year)); });
  p.setProperty('PROMO_AUTO', 'on');
  const t = ensurePromotionTrigger_();
  if (t.ok) p.deleteProperty('PROMO_TRIGGER_ERROR'); else p.setProperty('PROMO_TRIGGER_ERROR', t.error.substring(0, 400));
  return { auto: true, scheduled: t.ok, error: t.error };
}
 
/** Optional: run once from the script editor to switch automatic promotion on and create the nightly trigger (same as the Admin page button). */
function setupPromotion() {
  ownerOnly_();
  const r = setPromotionAutoCore_(true);
  if (r.scheduled) { Logger.log('Automatic yearly promotion is ON and will check every night at about 1 am.'); return; }
  Logger.log('Automatic yearly promotion is ON, but the nightly trigger could not be created.\n' +
             'Google said: ' + r.error + '\n' + promotionFixSteps_(r.error) + '\n' +
             'Until that is fixed, promotion still runs by itself the first time the web app is opened after 1 January.');
}
 
/** Run from the script editor if automatic promotion misbehaves: prints everything that matters to the Execution log. */
function diagnosePromotion() {
  const p = props_(), out = [];
  try { out.push('Permission status: ' + ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizationStatus()); }
  catch (err) { out.push('Permission check failed: ' + err.message); }
  const t = promotionTriggerState_();
  out.push('Nightly triggers found: ' + t.count + (t.error ? ' (could not read them: ' + t.error + ')' : ''));
  out.push('Automatic promotion switch: ' + (p.getProperty('PROMO_AUTO') || 'never set'));
  CONGREGATIONS.forEach(c => out.push(c + ': last promoted for year ' + (p.getProperty('PROMO_YEAR_' + c.toUpperCase()) || 'none') +
                                       '; last run ' + (p.getProperty('PROMO_LAST_' + c.toUpperCase()) || 'none')));
  const e = ensurePromotionTrigger_();
  out.push(e.ok ? 'Creating the trigger works.' : 'Creating the trigger fails: ' + e.error + '\n' + promotionFixSteps_(e.error));
  Logger.log(out.join('\n'));
}
 
/* ---------- Admin page ---------- */
function getPromotionStatus(congregation, token) {
  requireAdmin_(token);
  const c = cong_(congregation), p = props_(), year = currentYear_(), target = promotionYearFor_();
  const plan = planPromotion_(c, target);
  const last = promoLast_(c);
  const on = p.getProperty('PROMO_AUTO') === 'on', ts = on ? promotionTriggerState_() : { count: 0, error: '' };
  return { congregation: c, auto: on, scheduled: on && ts.count > 0,
           triggerNote: on && !ts.count ? (ts.error || p.getProperty('PROMO_TRIGGER_ERROR') || 'The nightly trigger has not been created.') : '', year: year,
           doneYear: Number(p.getProperty('PROMO_YEAR_' + c.toUpperCase()) || 0), target: target, last: last,
           alreadyDone: !!(last && last.year === target && !last.undone),
           preview: { promote: plan.promote, graduate: plan.graduate, unknown: plan.unknown, newer: plan.newer } };
}
 
function setPromotionAuto(on, token) {
  requireAdmin_(token);
  const r = setPromotionAutoCore_(!!on);
  return { auto: r.auto, scheduled: r.scheduled, error: r.error };
}
 
function promoteNow(congregation, token) {
  requireAdmin_(token);
  const c = cong_(congregation), target = promotionYearFor_(), last = promoLast_(c);
  if (last && last.year === target && !last.undone)
    throw new Error('Children were already moved up on ' + last.at + '. Undo that first if you need to run it again.');
  return runPromotion_(c, target, 'manual');
}
 
function undoPromotion(congregation, token) {
  requireAdmin_(token);
  const c = cong_(congregation), last = promoLast_(c);
  if (!last || last.undone) throw new Error('There is no promotion to undo.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = db_(c), sh = ss.getSheetByName('Learners'), log = ss.getSheetByName(PROMOTIONS_SHEET), tz = ss.getSpreadsheetTimeZone() || TIMEZONE;
    if (!sh || !log || log.getLastRow() < 2 || sh.getLastRow() < 2) throw new Error('The promotion log could not be found.');
    const entries = log.getRange(2, 1, log.getLastRow() - 1, PROMOTION_HEADERS.length).getValues();
    ensureLearnerNoteColumn_(sh);
    const data = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
    const byKey = new Map();
    data.forEach((r, i) => byKey.set(text_(r[1]).toLowerCase() + '|' + tsStr_(r[0], tz), i));
    let restored = 0, changed = 0;
    entries.forEach((e, k) => {
      if (e[0] !== last.runId || text_(e[11]) === 'Yes' || (e[8] !== 'Promoted' && e[8] !== 'Graduated')) return;
      const i = byKey.get(text_(e[4]).toLowerCase() + '|' + text_(e[5]));
      const r = i === undefined ? null : data[i];
      const intact = r && (e[8] === 'Promoted'
        ? normalize(r[2]) === normalize(e[7])                                            // still in the class it was moved to
        : normalize(r[2]) === normalize(e[6]) && text_(r[5]).toLowerCase() === 'no');    // still the deactivated graduate
      if (!intact) { changed++; return; }
      r[2] = e[6]; r[5] = e[9]; r[6] = e[10];
      entries[k][11] = 'Yes';
      restored++;
    });
    const n = data.length;
    sh.getRange(2, 3, n, 1).setValues(data.map(r => [r[2]]));
    sh.getRange(2, 6, n, 2).setValues(data.map(r => [r[5], r[6]]));
    log.getRange(2, 1, entries.length, PROMOTION_HEADERS.length).setValues(entries);
    last.undone = true;
    last.undoneAt = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd HH:mm');
    props_().setProperty('PROMO_LAST_' + c.toUpperCase(), JSON.stringify(last));
    return { restored: restored, changedSince: changed };
  } finally {
    lock.releaseLock();
  }
}
 
/** Admin: the children who finished Grade 9 and were deactivated, as a CSV. */
function getGraduatesCsv(congregation, token) {
  requireAdmin_(token);
  const c = cong_(congregation), sh = db_(c).getSheetByName('Learners');
  if (!sh || sh.getLastRow() < 2) return '';
  const cols = Math.min(7, sh.getMaxColumns());
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues()
    .map(r => { while (r.length < 7) r.push(''); return r; })
    .filter(r => text_(r[1]) && text_(r[5]).toLowerCase() === 'no' && /^Graduated/.test(text_(r[6])));
  if (!rows.length) return '';
  const lines = ['Learner,Parent or guardian,Phone,Last class,Graduated on'];
  rows.forEach(r => {
    const m = /^Graduated from (.+?) on (\d{4}-\d{2}-\d{2})/.exec(text_(r[6]));
    lines.push([csvq_(r[1]), csvq_(r[3]), csvq_(r[4]), csvq_(m ? m[1] : ''), m ? m[2] : ''].join(','));
  });
  return lines.join('\n');
}
 
/* PCEA logo (128 px PNG) used for the browser-tab icon */
const FAVICON_PNG_B64 = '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';