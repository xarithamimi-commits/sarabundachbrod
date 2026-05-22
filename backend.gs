const CONFIG = {
  SPREADSHEET_ID: "1jj_89k3U9y6s2aqZonhD1ZyQXQK2N0am3ukpZeMSogw",
  DRIVE_FOLDER_ID: "15pCgOdXnVyhNbh7RXbgYIypFVZTWZA_T",
  USER_SHEET: "Users",
  DATA_HEADERS: [
    "id",
    "docNumber",
    "direction",
    "title",
    "docDate",
    "status",
    "driveUrl",
    "createdBy",
    "createdAt",
  ],
};

function doGet(e) {
  return handleRequest_("GET", e);
}

function doPost(e) {
  return handleRequest_("POST", e);
}

function handleRequest_(method, e) {
  try {
    validateConfig_();
    const action = (e.parameter.action || "").trim();
    const payload = method === "POST" && e.postData ? JSON.parse(e.postData.contents || "{}") : e.parameter;
    const token = getToken_(e, payload);

    if (action === "login") return jsonResponse_(login_(payload));
    const session = validateSession_(token);

    if (action === "meta") return jsonResponse_(meta_(session));
    if (action === "documents") return jsonResponse_(documents_(payload, session));
    if (action === "nextDocNumber") return jsonResponse_(nextDocNumber_(payload, session));
    if (action === "createDocument") return jsonResponse_(createDocument_(payload, session));
    if (action === "updateStatus") return jsonResponse_(updateStatus_(payload, session));
    if (action === "deleteDocument") return jsonResponse_(deleteDocument_(payload, session));

    throw new Error("Unknown action");
  } catch (error) {
    return jsonResponse_({ success: false, message: error.message }, 400);
  }
}

function login_(payload) {
  const username = normalizeUsername_(payload.username);
  const password = normalizeText_(payload.password);
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const userSheet = ss.getSheetByName(CONFIG.USER_SHEET);
  if (!userSheet) throw new Error("ไม่พบชีต Users");
  const values = userSheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const [u, p, name, role] = values[i];
    const sheetUsername = normalizeUsername_(u);
    const sheetPassword = normalizeText_(p);
    if (sheetUsername === username && sheetPassword === password) {
      const token = Utilities.getUuid();
      CacheService.getScriptCache().put(
        "session_" + token,
        JSON.stringify({ username: u, name: name || u, role: String(role || "viewer").toLowerCase() }),
        21600
      );
      return {
        success: true,
        token,
        user: { username: u, name: name || u, role: String(role || "viewer").toLowerCase() },
      };
    }
  }
  throw new Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
}

function normalizeUsername_(value) {
  return normalizeText_(value).toLowerCase();
}

function normalizeText_(value) {
  return String(value == null ? "" : value).trim();
}

function meta_(session) {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const sheets = ss
    .getSheets()
    .map((s) => s.getName())
    .filter((name) => name !== CONFIG.USER_SHEET);
  return { success: true, sheets, user: session };
}

function validateConfig_() {
  if (CONFIG.SPREADSHEET_ID.indexOf("PUT_") === 0) {
    throw new Error("กรุณาตั้งค่า SPREADSHEET_ID ใน CONFIG");
  }
  if (CONFIG.DRIVE_FOLDER_ID.indexOf("PUT_") === 0) {
    throw new Error("กรุณาตั้งค่า DRIVE_FOLDER_ID ใน CONFIG");
  }
}

function documents_(payload, session) {
  const sheet = getDataSheet_(payload.sheetName);
  const rows = readRowsAsObjects_(sheet);

  const search = String(payload.search || "").toLowerCase();
  const date = String(payload.date || "");
  const status = String(payload.status || "");
  const direction = String(payload.direction || "");

  const filtered = rows.filter((row) => {
    if (search && !(String(row.title).toLowerCase().includes(search) || String(row.docNumber).toLowerCase().includes(search))) return false;
    if (date && String(row.docDate) !== date) return false;
    if (status && String(row.status) !== status) return false;
    if (direction && String(row.direction) !== direction) return false;
    return true;
  });

  return { success: true, documents: filtered, role: session.role };
}

function nextDocNumber_(payload, session) {
  requireRole_(session, ["admin", "officer"]);
  const sheet = getDataSheet_(payload.sheetName);
  const direction = String(payload.direction || "IN").toUpperCase();
  const prefix = direction === "OUT" ? "OUT" : "IN";
  const y = new Date().getFullYear() + 543;
  const rows = readRowsAsObjects_(sheet);
  let maxNumber = 0;
  rows.forEach((r) => {
    const n = String(r.docNumber || "");
    if (n.startsWith(prefix + "-" + y + "-")) {
      const current = Number(n.split("-").pop()) || 0;
      if (current > maxNumber) maxNumber = current;
    }
  });
  const next = String(maxNumber + 1).padStart(4, "0");
  return { success: true, docNumber: `${prefix}-${y}-${next}` };
}

function createDocument_(payload, session) {
  requireRole_(session, ["admin", "officer"]);
  const sheet = getDataSheet_(payload.sheetName);
  const blob = Utilities.newBlob(Utilities.base64Decode(payload.fileData), payload.mimeType || "application/pdf", payload.fileName || "document.pdf");
  const folder = DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  const file = folder.createFile(blob);
  file.setDescription(`เอกสาร ${payload.docNumber} โดย ${session.username}`);

  const id = Utilities.getUuid();
  const row = [
    id,
    payload.docNumber,
    payload.direction,
    payload.title,
    payload.docDate,
    payload.status,
    file.getUrl(),
    session.username,
    new Date().toISOString(),
  ];
  sheet.appendRow(row);
  return { success: true, id };
}

function updateStatus_(payload, session) {
  requireRole_(session, ["admin", "officer"]);
  const sheet = getDataSheet_(payload.sheetName);
  const range = sheet.getDataRange();
  const values = range.getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(payload.id)) {
      sheet.getRange(i + 1, 6).setValue(payload.status);
      return { success: true };
    }
  }
  throw new Error("ไม่พบเอกสารที่ต้องการอัปเดต");
}

function deleteDocument_(payload, session) {
  requireRole_(session, ["admin"]);
  const sheet = getDataSheet_(payload.sheetName);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(payload.id)) {
      const driveUrl = values[i][6];
      if (driveUrl) {
        try {
          const fileId = String(driveUrl).match(/[-\w]{25,}/);
          if (fileId && fileId[0]) DriveApp.getFileById(fileId[0]).setTrashed(true);
        } catch (error) {}
      }
      sheet.deleteRow(i + 1);
      return { success: true };
    }
  }
  throw new Error("ไม่พบเอกสารที่ต้องการลบ");
}

function readRowsAsObjects_(sheet) {
  const values = sheet.getDataRange().getValues();
  if (!values.length) return [];
  const headers = values[0];
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const obj = {};
    for (let j = 0; j < headers.length; j++) obj[headers[j]] = values[i][j];
    rows.push(obj);
  }
  return rows;
}

function getDataSheet_(sheetName) {
  const ss = SpreadsheetApp.openById(CONFIG.SPREADSHEET_ID);
  const name = String(sheetName || "").trim();
  if (!name || name === CONFIG.USER_SHEET) throw new Error("sheetName ไม่ถูกต้อง");
  const sheet = ss.getSheetByName(name);
  if (!sheet) throw new Error("ไม่พบชีตเอกสาร");

  const firstRow = sheet.getRange(1, 1, 1, CONFIG.DATA_HEADERS.length).getValues()[0];
  if (firstRow.join("|") !== CONFIG.DATA_HEADERS.join("|")) {
    sheet.getRange(1, 1, 1, CONFIG.DATA_HEADERS.length).setValues([CONFIG.DATA_HEADERS]);
  }
  return sheet;
}

function getToken_(e, payload) {
  const qToken = String(e.parameter.token || "").trim();
  if (qToken) return qToken;
  const bToken = String(payload && payload.token ? payload.token : "").trim();
  if (bToken) return bToken;
  return String(e.parameter.Authorization || "").replace("Bearer ", "").trim();
}

function validateSession_(token) {
  if (!token) throw new Error("ยังไม่ได้เข้าสู่ระบบ");
  const raw = CacheService.getScriptCache().get("session_" + token);
  if (!raw) throw new Error("Session หมดอายุ กรุณาเข้าสู่ระบบใหม่");
  return JSON.parse(raw);
}

function requireRole_(session, allowedRoles) {
  if (allowedRoles.indexOf(session.role) === -1) throw new Error("คุณไม่มีสิทธิ์ใช้งานฟังก์ชันนี้");
}

function jsonResponse_(obj, statusCode) {
  const out = ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  if (statusCode && statusCode >= 400) out.setContent(JSON.stringify(obj));
  return out;
}
