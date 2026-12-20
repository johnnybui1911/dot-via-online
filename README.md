# Đốt vía online

Trò vui giải trí dành cho shop online. MVP chạy trên trình duyệt điện thoại, không cần đăng nhập hay máy chủ.

Đây là bản để xem trước. Chưa đưa lên mạng công khai.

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

Lời chúc chỉ là câu vui. Ứng dụng không hứa đổi vận, và không hỏi tên hay ảnh khách.

## Lưu ảnh và video

- `Lưu ảnh` ghép cảnh 3D với lời chúc thành ảnh dọc.
- `Lưu video` ghi lại đoạn đốt vía và màn kết bằng `MediaRecorder`.
- Nếu trình duyệt hỗ trợ chia sẻ file, máy sẽ mở bảng chia sẻ. Nếu không, trình duyệt tải file về.

Trên iPhone, việc lưu video phụ thuộc Safari và chưa được thử trên máy thật trong bản này.
