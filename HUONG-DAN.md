# HƯỚNG DẪN — Chuyển app "Chấm điểm tự luận tự động" sang Google AI Studio

Gói ZIP này chứa trọn mã nguồn của app **Chấm điểm tự luận tự động — Cô Ánh Vân**,
viết lại đúng chuẩn dự án của **Google AI Studio Build** (React + TypeScript + Vite,
thư viện `@google/genai`). Chức năng bám đúng bản app đang chạy trong Muse:

- Form: môn học, lớp, tên học sinh; ô Đề bài (chữ) + tối đa 3 ảnh đề bài;
  ô Biểu điểm / đáp án chuẩn (không bắt buộc); tối đa 6 ảnh bài làm
  (xem trước, xoay, xoá); ô lệnh AI tùy chỉnh có sẵn lệnh mẫu.
- Gemini đọc ảnh và chấm theo biểu điểm: điểm từng ý (mỗi ý nhận xét đúng
  1 câu, có dẫn chứng trích từ bài làm), tổng điểm + xếp loại, tóm tắt 2 câu,
  điểm sáng, tối đa 3 lỗi chính kèm cách sửa, mục tiêu tuần tới,
  **nhận xét cho học sinh 3–4 câu ngắn gọn đủ ý**, bài tập riêng khắc phục lỗi.
- **Không có phần nhận xét / tin nhắn gửi phụ huynh** (đúng như bản hiện tại — cô đã bỏ hẳn).
- Báo cáo gọn: header môn/lớp + "Giáo viên: Phan Thị Ánh Vân", vòng điểm,
  bảng điểm chi tiết, điểm sáng, cần luyện thêm, mục tiêu tuần tới,
  nhận xét học sinh, bài tập riêng.
- Nút **In báo cáo** và **In phiếu bài tập riêng** (vùng in riêng + CSS khổ A4 —
  trong hộp thoại in chọn "Lưu dưới dạng PDF" để lưu thành file PDF),
  nút **tải file HTML** của báo cáo và của phiếu bài tập.
- Lịch sử chấm lưu bằng `localStorage` của trình duyệt (mở lại / xoá được).
- Ảnh được nén ngay trên trình duyệt (cạnh dài tối đa 1600px, JPEG) trước khi
  gửi cho Gemini nên chấm nhanh và tốn ít hạn mức.

---

## 1. Cấu trúc gói ZIP

| File / thư mục | Vai trò |
|---|---|
| `HUONG-DAN.md` | File hướng dẫn này |
| `package.json` | Khai báo thư viện (`@google/genai`, React…) và lệnh chạy |
| `metadata.json` | Tên app trong AI Studio: "Chấm điểm tự luận tự động — Cô Ánh Vân" |
| `index.html` | Trang gốc, tiêu đề tiếng Việt |
| `vite.config.ts` | Cấu hình Vite; nạp khóa `GEMINI_API_KEY` từ môi trường / file `.env` |
| `tsconfig.json` | Cấu hình TypeScript |
| `.env.example` | Mẫu file `.env` (chỉ cần khi chạy ngoài AI Studio) |
| `.gitignore` | Bỏ qua `node_modules`, `dist`, `.env` khi đưa lên Git |
| `src/main.tsx` | Điểm khởi động app |
| `src/App.tsx` | Toàn bộ giao diện + luồng chấm + lịch sử + in ấn |
| `src/gemini.ts` | Gọi Gemini: ghép lệnh chấm, schema JSON kết quả, xử lý lỗi |
| `src/report.ts` | Dựng file HTML độc lập của báo cáo & phiếu bài tập để tải về |
| `src/index.css` | Giao diện tông hồng + CSS in A4 (vùng in riêng cho báo cáo / phiếu) |

Khóa API **không** nằm trong code. Trong AI Studio, khóa được cấp qua biến
môi trường `process.env.GEMINI_API_KEY`; khi chạy ngoài AI Studio, khóa nằm
trong file `.env` của riêng cô. Đừng bao giờ dán khóa API vào code rồi chia sẻ.

---

## 2. Đưa code vào Google AI Studio Build — từng bước

> Cách chắc chắn nhất là tạo app mới rồi thay nội dung từng file theo đúng
> đường dẫn trong ZIP. (AI Studio Build hiện không có nút "nạp ZIP" trực tiếp
> cho mọi tài khoản; nếu tài khoản của cô có mục nhập dự án / Import thì nạp
> thẳng file ZIP này cũng được.)

1. Mở **https://aistudio.google.com** → đăng nhập tài khoản Google của cô.
2. Vào mục **Build** → **Create new app** (Tạo ứng dụng mới) → chọn mẫu
   **React** (hoặc tạo app trống dạng code). AI Studio sẽ sinh sẵn một dự án
   React + TypeScript + Vite có cấu trúc giống gói này.
3. Mở **trình sửa code** của app vừa tạo (biểu tượng `</>` / tab **Code** ở
   cột bên trái) — cô sẽ thấy cây file: `package.json`, `index.html`,
   `metadata.json`, `src/App.tsx`, …
4. Với **từng file trong ZIP**, làm như sau:
   - Giải nén ZIP trên máy (trên iPhone: mở app **Tệp** → chạm vào file ZIP
     là máy tự bung; trên máy tính: chuột phải → Giải nén / Extract).
   - Trong trình sửa code của AI Studio, mở file cùng đường dẫn, **xoá toàn
     bộ nội dung cũ và dán nội dung của file trong ZIP vào**, rồi lưu
     (AI Studio thường tự lưu).
   - Thứ tự nên làm: `metadata.json` → `package.json` → `index.html` →
     `vite.config.ts` → `tsconfig.json` → `src/main.tsx` → `src/index.css` →
     `src/gemini.ts` → `src/report.ts` → `src/App.tsx` → `HUONG-DAN.md`
     (file hướng dẫn không bắt buộc đưa vào).
   - File nào AI Studio chưa có (ví dụ `src/report.ts`, `src/index.css`):
     bấm **New file / Thêm file** trong cây file, đặt **đúng đường dẫn**
     `src/report.ts` (gõ cả phần `src/`), rồi dán nội dung.
   - File `src/App.css` (nếu mẫu của AI Studio có sẵn): xoá nội dung của nó
     hoặc xoá file — bản này không dùng `App.css`, giao diện nằm hết ở
     `src/index.css`.
5. Kiểm tra `package.json` đã có `"@google/genai"` trong `dependencies`
   (bản trong ZIP đã có sẵn). AI Studio sẽ tự cài thư viện khi chạy thử.
6. Kiểm tra `metadata.json` có tên app **"Chấm điểm tự luận tự động — Cô Ánh Vân"**.

## 3. Chạy thử trong AI Studio

1. Bấm nút **Preview / Chạy thử** (nút ▶ ở góc trên). App mở ở khung xem trước.
2. Điền thử: Môn = Toán, Lớp = THCS — Lớp 7, tên một học sinh, thêm 1–2 ảnh
   bài làm → bấm **Chấm bài ngay**.
3. Nếu báo lỗi "Chưa có khóa API Gemini": trong AI Studio, khóa thường được
   tự cấp cho app Build. Nếu app chưa có khóa, vào phần cài đặt của app /
   mục **API key** trong AI Studio để liên kết một khóa của cô (lấy tại
   https://aistudio.google.com/apikey), rồi chạy thử lại.
4. Kiểm tra đủ 4 việc: báo cáo hiện điểm + nhận xét; nút **In báo cáo** mở
   đúng vùng in báo cáo; nút **In phiếu bài tập riêng** mở đúng phiếu;
   mục **Lịch sử chấm** có phiếu vừa chấm, bấm vào mở lại được.
5. Khi ưng ý, cô có thể dùng nút **Share / Deploy** của AI Studio để lấy
   đường link dùng trên điện thoại (lưu ý mục 5 về chi phí bên dưới).

---

## 4. Chạy ngoài AI Studio (trên máy tính của cô)

Cần máy tính đã cài **Node.js** (bản 20 trở lên, tải tại https://nodejs.org).

1. Giải nén ZIP vào một thư mục, mở Terminal / Command Prompt tại thư mục đó.
2. Tạo khóa API miễn phí tại **https://aistudio.google.com/apikey**
   (đăng nhập Google → **Create API key** → sao chép khóa).
3. Sao chép file `.env.example` thành file mới tên `.env`, mở `.env` và điền:
   `GEMINI_API_KEY=` + khóa vừa sao chép. (File `.env` là bí mật — không gửi
   cho ai, không đưa lên mạng.)
4. Chạy lần lượt:
   - `npm install` (cài thư viện, chỉ chạy lần đầu)
   - `npm run dev` (chạy app) → mở đường link máy báo, thường là
     `http://localhost:5173`
5. Muốn dựng bản để đưa lên hosting (Vercel, Netlify…): `npm run build`,
   kết quả nằm trong thư mục `dist`. Khi đưa lên hosting, nhớ khai báo biến
   môi trường `GEMINI_API_KEY` trong phần cài đặt của hosting đó.

## 5. Lưu ý quan trọng

- **Chi phí / hạn mức khóa API:** tài khoản Google miễn phí có hạn mức
  Gemini miễn phí theo ngày/phút (số lượt thay đổi theo chính sách của
  Google từng thời kỳ). Chấm nhiều bài liên tục có thể chạm hạn mức và app
  sẽ báo "đã hết hạn mức" — đợi một lát rồi chấm tiếp. Nếu liên kết khóa
  với dự án Google Cloud đã bật thanh toán thì lượt chấm sẽ **tính phí theo
  lượng dùng** vào tài khoản của cô. Khóa API là của riêng cô — **không chia
  sẻ khóa cho người khác**, vì mọi lượt dùng đều tính vào hạn mức/tài khoản
  của cô.
- **App chạy công khai bằng khóa của cô:** nếu cô Deploy/Share app cho người
  khác dùng, họ sẽ dùng chung hạn mức (và phí, nếu có) của khóa API của cô.
  Chỉ chia sẻ link cho người thật sự cần.
- **Lịch sử chỉ lưu trên trình duyệt đang dùng:** phiếu chấm lưu bằng
  `localStorage` của trình duyệt trên chính máy đó. Đổi máy, đổi trình
  duyệt, hoặc xoá dữ liệu duyệt web là lịch sử mất — muốn giữ lâu dài, cô
  tải file HTML báo cáo về máy ngay sau khi chấm.
- **Ảnh bài làm được gửi cho Gemini** (dịch vụ của Google) để chấm — giống
  như khi dùng trong Muse. Tránh chụp kèm thông tin nhạy cảm ngoài bài làm.
- **Kết quả AI là bản nháp:** luôn kiểm tra lại điểm và nhận xét trước khi
  ghi điểm chính thức cho học sinh, nhất là các bài chữ viết khó đọc.
- **Muốn chấm sát biểu điểm nhất:** dán biểu điểm / đáp án chuẩn vào ô
  "Biểu điểm / đáp án chuẩn" — khi có biểu điểm, AI bắt buộc chấm đúng theo
  từng tiêu chí và mức điểm cô đã cho.
