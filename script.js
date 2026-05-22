const APP_CONFIG = {
  mode: "remote", // "local" หรือ "remote"
  apiBaseUrl: 'https://script.google.com/macros/s/AKfycbwgKVxPs-rauQ9Vj7y3JRd-m-22XdS_9ELXXVjpbLKJgOcBwyrQdiyIqzMCD7Wd1jonkw/exec',
  remoteTimeoutMs: 15000,
  fallbackToLocalWhenRemoteFails: false,
};

const LOCAL_TEST_USERS = [
  { username: "admin", password: "1234", name: "Admin Test", role: "admin" },
  { username: "officer", password: "1234", name: "Officer Test", role: "officer" },
  { username: "viewer", password: "1234", name: "Viewer Test", role: "viewer" },
  { username: "shin", password: "2550", name: "Shin", role: "admin" },
];
const LOCAL_TEST_SHEETS = ["หนังสือทั่วไป", "หนังสือด่วน"];
const LOCAL_TEST_STORAGE_KEY = "esarabun_local_docs_v2";

const appState = {
  token: "",
  user: null,
  docs: [],
  sheets: [],
  activeMode: APP_CONFIG.mode,
  hasShownFallbackAlert: false,
};

const rolePermissions = {
  admin: { canDelete: true, canWrite: true, canUpdateStatus: true },
  officer: { canDelete: false, canWrite: true, canUpdateStatus: true },
  viewer: { canDelete: false, canWrite: false, canUpdateStatus: false },
};

function byId(id) {
  return document.getElementById(id);
}

function normalizeText(value) {
  return String(value == null ? "" : value).trim();
}

function normalizeUsername(value) {
  return normalizeText(value).toLowerCase();
}

function can(permission) {
  const role = appState.user?.role || "viewer";
  return Boolean(rolePermissions[role]?.[permission]);
}

function setModeUI() {
  const badge = byId("mode-badge");
  if (!badge) return;
  const modeText = appState.activeMode === "remote" ? "REMOTE (Google API)" : "LOCAL TEST";
  badge.innerText = modeText;
  badge.classList.toggle("remote", appState.activeMode === "remote");
}

function setLoginHint() {
  const hintEl = byId("login-hint");
  if (!hintEl) return;
  if (appState.activeMode === "local") {
    hintEl.innerText =
      "โหมดทดสอบ: ใช้ admin/1234, officer/1234, viewer/1234 หรือ shin/2550";
  } else {
    hintEl.innerText = "โหมดใช้งานจริง: ตรวจสอบบัญชีในชีต Users";
  }
}

function setFormMessage(text, color) {
  const msg = byId("form-msg");
  msg.style.color = color;
  msg.innerText = text;
}

function togglePasswordVisibility() {
  const passwordInput = byId("password");
  const checkbox = byId("show-password");
  if (!passwordInput || !checkbox) return;
  passwordInput.type = checkbox.checked ? "text" : "password";
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => reject(new Error("เชื่อมต่อ API เกินเวลาที่กำหนด")), ms);
    promise
      .then((res) => {
        clearTimeout(id);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(id);
        reject(err);
      });
  });
}

async function remoteApiRequest(action, method, payload) {
  const queryToken = appState.token ? `&token=${encodeURIComponent(appState.token)}` : "";
  const url = `${APP_CONFIG.apiBaseUrl}?action=${encodeURIComponent(action)}${queryToken}`;
  const bodyPayload =
    method === "GET" ? undefined : { ...(payload || {}), token: appState.token || "" };
  const request = fetch(url, {
    method,
    // Use simple request content-type to reduce CORS/preflight issues on Apps Script Web App.
    headers: bodyPayload ? { "Content-Type": "text/plain;charset=utf-8" } : undefined,
    body: bodyPayload ? JSON.stringify(bodyPayload) : undefined,
  });
  const response = await withTimeout(request, APP_CONFIG.remoteTimeoutMs);
  const data = await response.json();
  if (!response.ok || data.success === false) {
    throw new Error(data.message || "เกิดข้อผิดพลาดจากระบบ");
  }
  return data;
}

async function apiRequest(action, method, payload) {
  if (appState.activeMode === "local") {
    return localApiRequest(action, payload);
  }

  try {
    return await remoteApiRequest(action, method, payload);
  } catch (error) {
    if (APP_CONFIG.fallbackToLocalWhenRemoteFails) {
      appState.activeMode = "local";
      setModeUI();
      setLoginHint();
      if (!appState.hasShownFallbackAlert) {
        appState.hasShownFallbackAlert = true;
        alert(
          "เชื่อมต่อ Google API ไม่ได้ ระบบสลับเป็น LOCAL TEST อัตโนมัติชั่วคราว"
        );
      }
      return localApiRequest(action, payload);
    }
    if (error instanceof TypeError) {
      throw new Error(
        "เชื่อมต่อ Google Web App ไม่ได้: ตรวจสอบ Deploy เป็น Anyone และใช้ URL /exec ล่าสุด"
      );
    }
    throw error;
  }
}

function getLocalDocs() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_TEST_STORAGE_KEY) || "[]");
  } catch (error) {
    return [];
  }
}

function setLocalDocs(docs) {
  localStorage.setItem(LOCAL_TEST_STORAGE_KEY, JSON.stringify(docs));
}

function clearLocalDocs() {
  localStorage.removeItem(LOCAL_TEST_STORAGE_KEY);
}

function seedLocalDocsIfEmpty() {
  if (getLocalDocs().length > 0) return;
  const y = new Date().getFullYear() + 543;
  setLocalDocs([
    {
      id: "seed-1",
      sheetName: "หนังสือทั่วไป",
      docNumber: `IN-${y}-0001`,
      direction: "IN",
      title: "หนังสือทดสอบระบบเริ่มต้น",
      docDate: new Date().toISOString().slice(0, 10),
      status: "รอดำเนินการ",
      driveUrl: "",
      createdBy: "system",
      createdAt: new Date().toISOString(),
    },
  ]);
}

async function localApiRequest(action, payload) {
  const data = payload || {};
  if (action === "login") {
    const username = normalizeUsername(data.username);
    const password = normalizeText(data.password);
    const matched = LOCAL_TEST_USERS.find(
      (u) => normalizeUsername(u.username) === username && normalizeText(u.password) === password
    );
    if (!matched) throw new Error("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง (LOCAL TEST)");
    return {
      success: true,
      token: `local-${Date.now()}`,
      user: { username: matched.username, name: matched.name, role: matched.role },
    };
  }

  if (action === "meta") {
    return { success: true, sheets: LOCAL_TEST_SHEETS, user: appState.user };
  }

  if (action === "documents") {
    const search = normalizeText(data.search).toLowerCase();
    const docs = getLocalDocs().filter((doc) => {
      if (data.sheetName && doc.sheetName !== data.sheetName) return false;
      if (
        search &&
        !(`${doc.title}`.toLowerCase().includes(search) ||
          `${doc.docNumber}`.toLowerCase().includes(search))
      ) {
        return false;
      }
      if (data.date && doc.docDate !== data.date) return false;
      if (data.status && doc.status !== data.status) return false;
      if (data.direction && doc.direction !== data.direction) return false;
      return true;
    });
    return { success: true, documents: docs };
  }

  if (action === "nextDocNumber") {
    const docs = getLocalDocs().filter(
      (d) => d.sheetName === data.sheetName && d.direction === data.direction
    );
    const year = new Date().getFullYear() + 543;
    const prefix = data.direction === "OUT" ? "OUT" : "IN";
    let max = 0;
    docs.forEach((d) => {
      const n = String(d.docNumber || "");
      if (n.startsWith(`${prefix}-${year}-`)) {
        max = Math.max(max, Number(n.split("-").pop()) || 0);
      }
    });
    return { success: true, docNumber: `${prefix}-${year}-${String(max + 1).padStart(4, "0")}` };
  }

  if (action === "createDocument") {
    const docs = getLocalDocs();
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    docs.push({
      id,
      sheetName: data.sheetName,
      docNumber: data.docNumber,
      direction: data.direction,
      title: data.title,
      docDate: data.docDate,
      status: data.status,
      driveUrl: "",
      createdBy: appState.user?.username || "local",
      createdAt: new Date().toISOString(),
    });
    setLocalDocs(docs);
    return { success: true, id };
  }

  if (action === "updateStatus") {
    const docs = getLocalDocs();
    const idx = docs.findIndex((d) => d.id === data.id && d.sheetName === data.sheetName);
    if (idx < 0) throw new Error("ไม่พบเอกสารที่ต้องการอัปเดต");
    docs[idx].status = data.status;
    setLocalDocs(docs);
    return { success: true };
  }

  if (action === "deleteDocument") {
    const docs = getLocalDocs();
    const next = docs.filter((d) => !(d.id === data.id && d.sheetName === data.sheetName));
    setLocalDocs(next);
    return { success: true };
  }

  throw new Error(`Local action ไม่รองรับ: ${action}`);
}

async function handleLogin(event) {
  event.preventDefault();
  const btn = byId("btn-login");
  const msg = byId("login-msg");
  btn.disabled = true;
  btn.innerText = "กำลังตรวจสอบ...";
  msg.innerText = "";
  try {
    const data = await apiRequest("login", "POST", {
      username: byId("username").value,
      password: byId("password").value,
    });
    appState.token = data.token;
    appState.user = data.user;
    byId("login-screen").classList.add("hidden");
    byId("app-screen").classList.remove("hidden");
    byId("display-user").innerText = `ผู้ใช้งาน: ${data.user.name} (${data.user.role})`;
    setupMenuByRole();
    await loadSheetNames();
  } catch (error) {
    msg.innerText = error.message || "เข้าสู่ระบบไม่สำเร็จ";
  } finally {
    btn.disabled = false;
    btn.innerText = "เข้าสู่ระบบ";
  }
}

function setupMenuByRole() {
  byId("menu-add").classList.toggle("hidden", !can("canWrite"));
  byId("menu-clear-local").classList.toggle("hidden", appState.activeMode !== "local");
}

async function loadSheetNames() {
  const data = await apiRequest("meta", "GET");
  appState.sheets = data.sheets || [];
  const viewSelector = byId("view-sheet-selector");
  const formSelector = byId("form-sheet-selector");
  viewSelector.innerHTML = "";
  formSelector.innerHTML = "";
  appState.sheets.forEach((name) => {
    viewSelector.innerHTML += `<option value="${name}">${name}</option>`;
    formSelector.innerHTML += `<option value="${name}">${name}</option>`;
  });
  byId("docDate").valueAsDate = new Date();
  await generateDocNumber();
  await loadTableData();
}

function logout() {
  window.location.reload();
}

function switchView(viewName) {
  byId("view-dashboard").classList.add("hidden");
  byId("view-add").classList.add("hidden");
  byId("menu-dashboard").classList.remove("active");
  byId("menu-add").classList.remove("active");
  if (viewName === "dashboard") {
    byId("view-dashboard").classList.remove("hidden");
    byId("menu-dashboard").classList.add("active");
    byId("page-title").innerText = "ภาพรวมระบบ";
    loadTableData();
    return;
  }
  byId("view-add").classList.remove("hidden");
  byId("menu-add").classList.add("active");
  byId("page-title").innerText = "ลงทะเบียนเอกสารใหม่";
}

function updateCards(documents) {
  let wait = 0;
  let done = 0;
  documents.forEach((doc) => {
    if (doc.status === "ดำเนินการแล้ว") done += 1;
    else wait += 1;
  });
  byId("total-docs").innerText = String(documents.length);
  byId("wait-docs").innerText = String(wait);
  byId("done-docs").innerText = String(done);
}

async function loadTableData() {
  byId("loading-table").classList.remove("hidden");
  try {
    const data = await apiRequest("documents", "POST", {
      sheetName: byId("view-sheet-selector").value,
      search: byId("search-input").value,
      date: byId("date-input").value,
      status: byId("status-filter").value,
      direction: byId("direction-filter").value,
    });
    appState.docs = data.documents || [];
    renderTable(appState.docs);
  } catch (error) {
    alert(error.message || "โหลดข้อมูลไม่สำเร็จ");
  } finally {
    byId("loading-table").classList.add("hidden");
  }
}

function renderTable(documents) {
  const thead = byId("table-head");
  const tbody = byId("table-body");
  thead.innerHTML = `<tr>
    <th>เลขที่หนังสือ</th>
    <th>รับ/ส่ง</th>
    <th>ชื่อเรื่อง</th>
    <th>วันที่</th>
    <th>สถานะ</th>
    <th>ไฟล์แนบ</th>
    ${can("canDelete") ? "<th>ลบ</th>" : ""}
  </tr>`;

  if (!documents.length) {
    tbody.innerHTML = `<tr><td colspan="${can("canDelete") ? 7 : 6}" style="text-align:center;">ไม่พบข้อมูลเอกสาร</td></tr>`;
    updateCards([]);
    return;
  }

  tbody.innerHTML = documents
    .map((doc) => {
      const done = doc.status === "ดำเนินการแล้ว";
      const statusClass = done ? "done" : "wait";
      const statusControl = can("canUpdateStatus")
        ? `<select onchange="updateStatus('${doc.id}', this.value)">
            <option value="รออนุมัติ" ${doc.status === "รออนุมัติ" ? "selected" : ""}>รออนุมัติ</option>
            <option value="รอดำเนินการ" ${doc.status === "รอดำเนินการ" ? "selected" : ""}>รอดำเนินการ</option>
            <option value="ดำเนินการแล้ว" ${doc.status === "ดำเนินการแล้ว" ? "selected" : ""}>ดำเนินการแล้ว</option>
          </select>`
        : `<span class="status ${statusClass}">${doc.status}</span>`;
      const deleteBtn = can("canDelete")
        ? `<td><button class="btn-delete" onclick="deleteDoc('${doc.id}')">ลบ</button></td>`
        : "";
      const link = doc.driveUrl
        ? `<a class="file-link" target="_blank" rel="noopener noreferrer" href="${doc.driveUrl}">เปิดไฟล์</a>`
        : "-";

      return `<tr>
          <td>${doc.docNumber || "-"}</td>
          <td>${doc.direction === "OUT" ? "ส่งออก" : "รับเข้า"}</td>
          <td>${doc.title || "-"}</td>
          <td>${doc.docDate || "-"}</td>
          <td>${statusControl}</td>
          <td>${link}</td>
          ${deleteBtn}
      </tr>`;
    })
    .join("");

  updateCards(documents);
}

async function updateStatus(docId, status) {
  if (!can("canUpdateStatus")) return;
  try {
    await apiRequest("updateStatus", "POST", {
      id: docId,
      sheetName: byId("view-sheet-selector").value,
      status,
    });
    await loadTableData();
  } catch (error) {
    alert(error.message || "อัปเดตสถานะไม่สำเร็จ");
  }
}

async function deleteDoc(docId) {
  if (!can("canDelete")) return;
  if (!confirm("คุณต้องการลบเอกสารนี้ใช่หรือไม่?")) return;
  try {
    await apiRequest("deleteDocument", "POST", {
      id: docId,
      sheetName: byId("view-sheet-selector").value,
    });
    await loadTableData();
  } catch (error) {
    alert(error.message || "ลบข้อมูลไม่สำเร็จ");
  }
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function generateDocNumber() {
  const sheetName = byId("form-sheet-selector").value;
  const direction = byId("direction").value;
  if (!sheetName || !direction) return;
  const data = await apiRequest("nextDocNumber", "POST", { sheetName, direction });
  byId("docNum").value = data.docNumber || "";
}

async function submitForm(event) {
  event.preventDefault();
  if (!can("canWrite")) {
    alert("คุณไม่มีสิทธิ์เพิ่มเอกสาร");
    return;
  }
  const form = byId("docForm");
  const file = form.uploadFile.files[0];
  if (!file) {
    alert("กรุณาแนบไฟล์ PDF");
    return;
  }
  const btn = byId("btn-submit");
  btn.disabled = true;
  btn.innerText = "กำลังบันทึก...";
  setFormMessage("", "black");
  try {
    const payload = {
      sheetName: form.targetSheet.value,
      direction: form.direction.value,
      docNumber: form.docNum.value,
      docDate: form.docDate.value,
      title: normalizeText(form.docTitle.value),
      status: form.status.value,
      fileName: file.name,
      mimeType: file.type || "application/pdf",
      fileData: appState.activeMode === "remote" ? await toBase64(file) : "",
    };
    await apiRequest("createDocument", "POST", payload);
    setFormMessage("บันทึกข้อมูลสำเร็จ", "green");
    form.reset();
    byId("docDate").valueAsDate = new Date();
    await generateDocNumber();
    await loadTableData();
  } catch (error) {
    setFormMessage(error.message || "บันทึกข้อมูลไม่สำเร็จ", "red");
  } finally {
    btn.disabled = false;
    btn.innerText = "บันทึกข้อมูลและอัปโหลด";
  }
}

function clearLocalTestData() {
  if (appState.activeMode !== "local") return;
  if (!confirm("ต้องการล้างข้อมูลทดสอบทั้งหมดหรือไม่?")) return;
  clearLocalDocs();
  seedLocalDocsIfEmpty();
  loadTableData();
}

function bindEvents() {
  byId("login-form").addEventListener("submit", handleLogin);
  byId("show-password").addEventListener("change", togglePasswordVisibility);
  byId("docForm").addEventListener("submit", submitForm);
  byId("menu-dashboard").addEventListener("click", () => switchView("dashboard"));
  byId("menu-add").addEventListener("click", () => switchView("add"));
  byId("menu-clear-local").addEventListener("click", clearLocalTestData);
  byId("menu-logout").addEventListener("click", logout);
  byId("view-sheet-selector").addEventListener("change", loadTableData);
  byId("form-sheet-selector").addEventListener("change", generateDocNumber);
  byId("direction").addEventListener("change", generateDocNumber);
  byId("btn-generate-number").addEventListener("click", generateDocNumber);
  byId("btn-search").addEventListener("click", loadTableData);
  byId("btn-reset").addEventListener("click", () => {
    byId("search-input").value = "";
    byId("date-input").value = "";
    byId("status-filter").value = "";
    byId("direction-filter").value = "";
    loadTableData();
  });
}

function initializeApp() {
  if (appState.activeMode === "local") {
    seedLocalDocsIfEmpty();
  }
  setModeUI();
  setLoginHint();
  bindEvents();
}

initializeApp();