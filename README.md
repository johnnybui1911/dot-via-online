# Đốt vía online

Trò vui giải trí dành cho shop online. MVP chạy trên trình duyệt điện thoại, không cần đăng nhập hay máy chủ.

Bản đang chạy: https://dotvia.jblabs.me

## Chạy thử

```bash
npm install
npm run dev
```

Mở địa chỉ Vite in ra, thường là `http://localhost:5173`. Trên điện thoại cùng mạng, dùng địa chỉ Network.

Luồng:

1. Màn đầu: toàn cảnh sân đình và một nút `BẮT ĐẦU`.
2. Bấm `BẮT ĐẦU`: máy quay lướt lại gần tờ `SỚ ĐỐT VÍA` để đọc rõ chữ. Ghi tên shop (không bắt buộc, mặc định `Khang Nguyên Store`), chọn `Hôm nay ế khách` hoặc `Khách ám vía`, hoặc tự kể chuyện hôm nay (tối đa 40 ký tự). Chọn một chuyện có sẵn thì xoá chữ tự kể, gõ chữ tự kể thì bỏ chọn chuyện có sẵn. Tờ sớ đổi theo ngay khi gõ.
3. Bấm `Đốt vía`. Tờ sớ cháy ngay trước mặt, kèm câu `Vía lành thì ở, vía dữ thì đi`, rồi máy quay lùi dần về toàn cảnh.
4. Màn kết: sân đình bừng sáng, tiền và vàng rơi, lời chúc vui, nút `Lưu video`, `Lưu ảnh`, và `Đốt lại lần nữa` (quay lại bước ghi tên, không về màn đầu).

Máy quay không tự chạy. Nó chỉ đổi góc khi chuyển bước, hoặc khi bạn kéo để xoay, cuộn hoặc chụm hai ngón để phóng to. Đang lướt mà bạn kéo hay phóng to thì máy dừng lướt và giữ góc của bạn. Nếu máy đặt chế độ giảm chuyển động, máy quay đổi góc tức thì thay vì lướt.

## Âm thanh

Toàn bộ âm thanh được tổng hợp bằng Web Audio ngay trên máy, không tải file nào: gió đêm và tiếng dế trước khi đốt, lửa bùng và lách tách khi đốt, tiếng chuông chùa lúc sân bừng sáng, tiếng tiền vàng leng keng khi lộc rơi, và nền ấm hơn ở màn kết. Âm thanh chỉ bắt đầu khi bấm `BẮT ĐẦU`, tạm dừng khi chuyển sang thẻ khác, và có nút loa ở góc trên để tắt hoặc bật (chỉ nhớ trong lần mở trang này). Video lưu lại có kèm tiếng nếu trình duyệt ghi được tiếng; nếu không, video vẫn lưu nhưng không có tiếng.

Lời chúc chỉ là câu vui. Ứng dụng không hứa đổi vận, và không hỏi tên hay ảnh khách.

## Lưu ảnh và video

- `Lưu ảnh` ghép cảnh 3D với lời chúc thành ảnh dọc.
- `Lưu video` ghi lại đoạn đốt vía và màn kết, cả hình và tiếng, bằng `MediaRecorder`.
- Nếu trình duyệt hỗ trợ chia sẻ file, máy sẽ mở bảng chia sẻ. Nếu không, trình duyệt tải file về.

Trên iPhone, việc lưu video phụ thuộc Safari và chưa được thử trên máy thật trong bản này.

## Cảnh 3D và mô hình

Cảnh là một sân đình đêm rằm. Mô hình (cổng tam quan, tường bao, sân gạch, đèn đá, cây, lư đồng, tiền xu, thỏi vàng, phong bao, tờ sớ) được dựng bằng script Blender trong `blender/` và xuất thành ba file GLB trong `public/models/`. Các file GLB đã nằm sẵn trong repo, nên chạy và build ứng dụng không cần Blender.

Chỉ khi muốn sửa mô hình mới cần Blender (đã thử với bản 5.3):

```bash
npm run build:models
```

Chi tiết về script nằm ở [`blender/README.md`](blender/README.md).

Ứng dụng tự chọn một trong ba mức chất lượng (cao, vừa, thấp) theo máy, và tự hạ mức khi tốc độ khung hình thấp. Mức hiện tại, tốc độ khung hình và trạng thái âm thanh (`window.__dotVia.audio`) xem được ở `window.__dotVia` trong console.

## Kiểm tra và đưa lên mạng

```bash
npm test
npm run build
npm run deploy
```

`npm run deploy` build rồi đưa thư mục `dist/` lên Cloudflare Workers theo [`wrangler.jsonc`](wrangler.jsonc), gắn với tên miền `dotvia.jblabs.me`. Cần đăng nhập trước bằng `npx wrangler login`.
