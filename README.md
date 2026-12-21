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

1. Màn đầu: ảnh tĩnh toàn cảnh của mẫu đang chọn (cảnh 3D chỉ dựng khi bấm `BẮT ĐẦU`, nên đổi mẫu ở đây rất nhẹ), tiêu đề `Đốt vía online` ở giữa màn hình, ba thẻ chọn mẫu cảnh (xem phần Mẫu cảnh) và nút `BẮT ĐẦU`.
2. Bấm `BẮT ĐẦU`: máy quay lướt lại gần tờ `SỚ ĐỐT VÍA` để đọc rõ chữ. Ghi tên shop (không bắt buộc, mặc định `Khang Nguyên Store`), chọn `Hôm nay ế khách` hoặc `Khách ám vía`, hoặc tự kể chuyện hôm nay (tối đa 40 ký tự). Chọn một chuyện có sẵn thì xoá chữ tự kể, gõ chữ tự kể thì bỏ chọn chuyện có sẵn. Tờ sớ đổi theo ngay khi gõ.
3. Bấm `Đốt vía`. Tờ sớ cháy ngay trước mặt, kèm câu `Vía lành thì ở, vía dữ thì đi`, rồi máy quay lùi dần về toàn cảnh.
4. Màn kết: cảnh bừng sáng, tiền và vàng rơi, tên shop to nhất trên một dòng, bên dưới là lời chúc vui, nút `Lưu video`, `Lưu ảnh`, `Đốt lại lần nữa` (quay lại bước ghi tên) và `Đổi mẫu` (về màn đầu để chọn mẫu khác).

Máy quay không tự chạy. Nó chỉ đổi góc khi chuyển bước, hoặc khi bạn kéo để xoay, cuộn hoặc chụm hai ngón để phóng to. Đang lướt mà bạn kéo hay phóng to thì máy dừng lướt và giữ góc của bạn. Nếu máy đặt chế độ giảm chuyển động, máy quay đổi góc tức thì thay vì lướt.

## Mẫu cảnh

Có ba mẫu, chọn ở màn đầu (chỉ đổi được ở đó; ở màn kết bấm `Đổi mẫu` để quay lại):

| Mẫu | Mã | Ghi chú |
| --- | --- | --- |
| Sơn Mài (mặc định) | `lacquer` | sơn mài đen, son và vàng |
| Sân Đình | `courtyard` | sân đình đêm rằm, mô hình trong `public/models/` |
| Nhẹ Nhàng | `gentle` | tiệm nhỏ màu phấn lúc chạng vạng |

Chọn mẫu bằng `?theme=lacquer|courtyard|gentle` trên địa chỉ trang (giá trị sai thì dùng mặc định), hoặc bấm thẻ ở màn đầu; lựa chọn được nhớ trong lần mở trang này. Mỗi mẫu là một khối mã riêng, chỉ tải khi được chọn: trang mở mặc định chỉ tải Sơn Mài (khoảng 1,1 MB, chưa nén), còn mô hình và bộ giải nén Draco của Sân Đình chỉ tải khi chọn Sân Đình. Đổi mẫu thì cảnh cũ được giải phóng (`dispose()`) và cảnh mới dựng trên một thẻ `<canvas>` mới.

Giao diện (phông, màu, nút, ô nhập, kiểu chữ ở màn kết, ảnh và video lưu lại) đổi theo mẫu nhờ các biến CSS trong `src/styles.css`, mỗi mẫu một khối `:root[data-theme="..."]`. Phông tự lưu trong `public/fonts/` (gói `@fontsource`, chỉ bộ Latin và Việt, chỉ các độ đậm đang dùng) và chỉ tải khi mẫu cần đến. Âm thanh có hồ sơ riêng cho từng mẫu trong `src/audio.js`.

### Thêm một mẫu

1. Tạo `src/themes/<mã>.js` xuất `async function createScene(canvas, { onProgress, onUserCamera })` (`onProgress(0..1)` báo tiến độ tải; `onUserCamera()` gọi khi người dùng kéo hoặc phóng to). Hàm trả về:
   `{ renderer, camera, resize(), setPaper(shopName, story), setPhase("start" | "burn" | "result"), setBurn(0..1), update(time, dt), render(), goToView("paper" | "wide", { region, instant, seconds, fill }), quality: { tier, fps }, getPhase(), getMood(), dispose() }`.
   Cảnh chỉ dùng `canvas` được đưa vào, và `dispose()` phải giải phóng mọi thứ trên GPU và bộ nhớ cảnh đó giữ.
2. Thêm mã vào `src/theme-ids.js` và một mục (nhãn, ảnh xem trước vuông và hai ảnh nền màn đầu `<mã>-portrait.jpg`, `<mã>-landscape.jpg` trong `public/themes/`, hàm tải, các phông canvas cần nạp) vào `src/themes.js`.
3. Thêm khối `:root[data-theme="<mã>"]` vào `src/styles.css` và một hồ sơ âm thanh vào `src/audio.js`.

## Âm thanh

Toàn bộ âm thanh được tổng hợp bằng Web Audio ngay trên máy, không tải file nào: gió đêm và tiếng dế trước khi đốt, lửa bùng và lách tách khi đốt, tiếng chuông chùa lúc sân bừng sáng (mẫu Nhẹ Nhàng dùng chuông nhẹ và một chuỗi nốt hộp nhạc, nền êm hơn), tiếng tiền vàng leng keng khi lộc rơi, và nền ấm hơn ở màn kết. Âm thanh chỉ bắt đầu khi bấm `BẮT ĐẦU`, tạm dừng khi chuyển sang thẻ khác, và có nút loa ở góc trên để tắt hoặc bật (chỉ nhớ trong lần mở trang này). Video lưu lại có kèm tiếng nếu trình duyệt ghi được tiếng; nếu không, video vẫn lưu nhưng không có tiếng.

Lời chúc chỉ là câu vui. Ứng dụng không hứa đổi vận, và không hỏi tên hay ảnh khách.

## Lưu ảnh và video

- `Lưu ảnh` ghép cảnh 3D với lời chúc thành ảnh dọc.
- `Lưu video` ghi lại đoạn đốt vía và màn kết, cả hình và tiếng, bằng `MediaRecorder`.
- Nếu trình duyệt hỗ trợ chia sẻ file, máy sẽ mở bảng chia sẻ. Nếu không, trình duyệt tải file về.

Trên iPhone, việc lưu video phụ thuộc Safari và chưa được thử trên máy thật trong bản này.

## Cảnh 3D và mô hình

Mẫu Sân Đình là một sân đình đêm rằm. Mô hình (cổng tam quan, tường bao, sân gạch, đèn đá, cây, lư đồng, tiền xu, thỏi vàng, phong bao, tờ sớ) được dựng bằng script Blender trong `blender/` và xuất thành ba file GLB trong `public/models/`. Các file GLB đã nằm sẵn trong repo, nên chạy và build ứng dụng không cần Blender.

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
