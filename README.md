# Đốt vía online

Trò vui giải trí dành cho shop online. MVP chạy trên trình duyệt điện thoại, không cần đăng nhập hay máy chủ.

Bản đang chạy: https://dotviaonline.jblabs.me

## Chạy thử

```bash
npm install
npm run dev
```

Mở địa chỉ Vite in ra, thường là `http://localhost:5173`. Trên điện thoại cùng mạng, dùng địa chỉ Network.

Luồng:

1. Màn bắt đầu: tên shop không bắt buộc, mặc định `Tiệm Nhà Mây`. Có thể chọn `Hôm nay ế khách` hoặc `Khách ám vía`.
2. Bấm `Đốt vía`. Tờ giấy có tên shop cháy, lửa chạm đáy tờ giấy, kèm câu `Vía lành thì ở, vía dữ thì đi`.
3. Màn kết: tiền và vàng rơi, lời chúc vui, nút `Lưu video`, `Lưu ảnh`, và `Đốt lại lần nữa`.

Ở cả ba màn, kéo để xoay góc máy, cuộn hoặc chụm hai ngón để phóng to, hoặc bấm một trong các nút góc máy có sẵn. Trước khi đốt, sân đình tối và vắng. Sau khi đốt, đèn bật sáng và tiền xu, thỏi vàng, phong bao rơi đầy khung hình.

Lời chúc chỉ là câu vui. Ứng dụng không hứa đổi vận, và không hỏi tên hay ảnh khách.

## Lưu ảnh và video

- `Lưu ảnh` ghép cảnh 3D với lời chúc thành ảnh dọc.
- `Lưu video` ghi lại đoạn đốt vía và màn kết bằng `MediaRecorder`.
- Nếu trình duyệt hỗ trợ chia sẻ file, máy sẽ mở bảng chia sẻ. Nếu không, trình duyệt tải file về.

Trên iPhone, việc lưu video phụ thuộc Safari và chưa được thử trên máy thật trong bản này.

## Cảnh 3D và mô hình

Cảnh là một sân đình đêm rằm. Mô hình (cổng tam quan, tường bao, sân gạch, đèn đá, cây, lư đồng, tiền xu, thỏi vàng, phong bao, tờ sớ) được dựng bằng script Blender trong `blender/` và xuất thành ba file GLB trong `public/models/`. Các file GLB đã nằm sẵn trong repo, nên chạy và build ứng dụng không cần Blender.

Chỉ khi muốn sửa mô hình mới cần Blender (đã thử với bản 5.3):

```bash
npm run build:models
```

Chi tiết về script nằm ở [`blender/README.md`](blender/README.md).

Ứng dụng tự chọn một trong ba mức chất lượng (cao, vừa, thấp) theo máy, và tự hạ mức khi tốc độ khung hình thấp. Mức hiện tại và tốc độ khung hình xem được ở `window.__dotVia` trong console.

## Kiểm tra và đưa lên mạng

```bash
npm test
npm run build
npm run deploy
```

`npm run deploy` build rồi đưa thư mục `dist/` lên Cloudflare Workers theo [`wrangler.jsonc`](wrangler.jsonc), gắn với tên miền `dotviaonline.jblabs.me`. Cần đăng nhập trước bằng `npx wrangler login`.
