# e-Saraban (Google Drive + Google Sheets)

## 1) เตรียม Google Sheet

- สร้าง Google Sheet 1 ไฟล์
- สร้างชีต `Users` และหัวตารางแถวแรกเป็น:
  - `username | password | name | role`
- role ใช้ค่า: `admin`, `officer`, `viewer`
- สร้างชีตเอกสารอย่างน้อย 1 ชีต (เช่น `หนังสือทั่วไป`)
- ใส่หัวตารางแถวแรกของทุกชีตเอกสารเป็น:
  - `id | docNumber | direction | title | docDate | status | driveUrl | createdBy | createdAt`

## 2) เตรียม Google Drive

- สร้างโฟลเดอร์สำหรับเก็บ PDF
- คัดลอก Folder ID จาก URL

## 3) Deploy Google Apps Script

- เปิด [Google Apps Script](https://script.google.com/)
- สร้างโปรเจกต์ใหม่ แล้ววางโค้ดจากไฟล์ `backend.gs`
- แก้ค่าใน `CONFIG`
  - `SPREADSHEET_ID`
  - `DRIVE_FOLDER_ID`
- Deploy > New deployment > Web app
  - Execute as: `Me`
  - Who has access: `Anyone with the link` (หรือกำหนดตามนโยบายหน่วยงาน)
- คัดลอก Web App URL

## 4) เชื่อม Frontend

- เปิดไฟล์ `script.js`
- ตั้งค่าใน `APP_CONFIG`
  - `mode: "remote"` เมื่อต้องการเชื่อมระบบจริง
  - `apiBaseUrl` เป็น Web App URL จากข้อ 3
  - `fallbackToLocalWhenRemoteFails: true` เพื่อสลับเข้าโหมดทดสอบอัตโนมัติเมื่อ API ล่ม

## 5) สิทธิ์การใช้งาน

- `admin`: เพิ่ม/แก้สถานะ/ลบ
- `officer`: เพิ่ม/แก้สถานะ
- `viewer`: อ่านและค้นหาอย่างเดียว

## 6) โหมดทดสอบแมนนวล (ใช้งานได้ทันที)

- ตั้ง `APP_CONFIG.mode` เป็น `"local"`
- บัญชีเริ่มต้น:
  - `admin / 1234`
  - `officer / 1234`
  - `viewer / 1234`
  - `shin / 2550`
- สามารถกดเมนู `ล้างข้อมูลทดสอบ` เพื่อล้างข้อมูลเอกสารในเครื่องได้