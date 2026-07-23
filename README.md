# cron-job.org Cleaner

Tự động dọn dẹp các cron job trên [cron-job.org](https://cron-job.org) đã bị **tắt (disabled)** —
bao gồm cả những job bạn tự tắt tay, lẫn những job mà cron-job.org **tự động vô hiệu hóa** sau khi
thất bại liên tục hơn 25 lần (đây là cách họ định nghĩa job "hỏng/hết hạn URL").

Chạy hoàn toàn trên **Cloudflare Workers (Free plan)**, có dashboard web để cấu hình, xem lịch sử,
và bấm chạy tay — không cần đụng dòng lệnh sau khi deploy xong.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/YOUR_GITHUB_USERNAME/cron-job-org-cleaner)

> ⚠️ Thay `YOUR_GITHUB_USERNAME` bằng username GitHub của bạn sau khi push repo này lên, để nút bấm trỏ đúng repo.

---

## 1. Deploy bằng nút bấm (khuyến nghị — không cần cài gì)

1. Push repo này lên GitHub của bạn (xem mục 4).
2. Bấm nút **Deploy to Cloudflare** ở trên (hoặc trong README trên GitHub của bạn).
3. Đăng nhập Cloudflare, Cloudflare sẽ:
   - Tự tạo repo mới trên tài khoản GitHub/GitLab của bạn từ repo này.
   - Tự tạo KV namespace (`CONFIG_KV`) và gắn vào Worker.
   - Hỏi bạn nhập 2 giá trị bí mật (secret):
     - `CRON_JOB_ORG_API_KEY` — API key lấy tại cron-job.org → Console → **Settings** → **API key**.
     - `ADMIN_TOKEN` — một mật khẩu bạn tự đặt để bảo vệ dashboard (gợi ý: chạy `openssl rand -hex 24` để có chuỗi ngẫu nhiên).
4. Bấm Deploy. Xong — bạn sẽ nhận được URL dạng `https://cron-job-org-cleaner.<subdomain>.workers.dev`.
5. Mở URL đó, nhập `ADMIN_TOKEN` để vào dashboard.

## 2. Deploy thủ công bằng Wrangler CLI (nếu không dùng nút bấm)

```bash
git clone https://github.com/YOUR_GITHUB_USERNAME/cron-job-org-cleaner.git
cd cron-job-org-cleaner
npm install

# Tạo KV namespace và dán id trả về vào wrangler.jsonc (trường "id")
npx wrangler kv namespace create CONFIG_KV

# Cấu hình 2 secret
npx wrangler secret put CRON_JOB_ORG_API_KEY
npx wrangler secret put ADMIN_TOKEN

# Deploy
npx wrangler deploy
```

Chạy thử ở máy local trước khi deploy (tùy chọn):

```bash
cp .dev.vars.example .dev.vars   # rồi điền giá trị thật vào .dev.vars
npx wrangler dev
```

## 3. Dùng dashboard

Mở URL Worker của bạn:

- Nhập `ADMIN_TOKEN` để đăng nhập.
- **Chế độ thử (dry-run)**: mặc định **BẬT** — hệ thống chỉ liệt kê job sẽ bị xóa, không xóa thật.
  Hãy bấm **▶ Chạy ngay** vài lần, xem log, chắc chắn đúng ý rồi mới tắt dry-run.
- **Xóa job đang bị tắt**: bật/tắt việc xóa các job `enabled = false`.
- **Số job xóa tối đa mỗi lần chạy**: giới hạn an toàn, tối đa 45 (xem phần giới hạn Cloudflare Free bên dưới).
- **Bỏ qua job có tiêu đề bắt đầu bằng**: danh sách "giữ lại" đơn giản — job nào có tiêu đề khớp tiền tố này sẽ không bao giờ bị đụng tới, dù đang tắt.
- **Lịch sử chạy gần nhất**: xem các lần chạy gần đây — tổng số job, số ứng viên, số đã xóa, số lỗi.

Lịch tự động mặc định chạy **mỗi ngày lúc 03:00 UTC**. Muốn đổi lịch: vào Cloudflare dashboard →
**Workers & Pages** → chọn Worker này → **Settings** → **Triggers** → **Cron Triggers** → sửa trực
tiếp, không cần deploy lại.

## 4. Đưa lên GitHub

```bash
cd cron-job-org-cleaner
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/cron-job-org-cleaner.git
git push -u origin main
```

Sau đó sửa link trong nút bấm ở đầu README này để trỏ đúng repo, rồi commit lại.

---

## Giới hạn của Cloudflare Workers Free plan — và cách project này xử lý

| Giới hạn (Free plan) | Giá trị | Ảnh hưởng & cách xử lý trong code |
|---|---|---|
| Request/ngày | 100.000 | Dư thừa cho việc chạy 1 lần/ngày + vài lần bấm tay. |
| CPU time / lần gọi | 10ms (chỉ tính thời gian xử lý thật, **không tính** thời gian chờ mạng/fetch) | Code chỉ lọc mảng JSON và gọi `fetch`, gần như không tốn CPU — nằm gọn trong 10ms kể cả với danh sách vài trăm job. |
| **Subrequest / lần gọi Worker** | **50** (`fetch` ra ngoài, kể cả gọi API cron-job.org) | Đây là giới hạn *quan trọng nhất* với app này: 1 lần chạy = 1 lần gọi "list jobs" + N lần gọi "delete". Code đã **tự giới hạn tối đa 45 lần xóa mỗi lần chạy** (`FREE_TIER_SUBREQUEST_SAFETY_CAP` trong `src/cleaner.ts`), để chừa dư 5 subrequest phòng trường hợp cần retry/log. Nếu có nhiều hơn 45 job cần xóa, phần còn lại (`skippedDueToLimit`) sẽ được xử lý ở **lần chạy kế tiếp** theo lịch cron — không cần bạn làm gì thêm. |
| Cron Triggers | Có hỗ trợ trên Free plan | Đã cấu hình sẵn trong `wrangler.jsonc`. |
| KV: reads/ghi | 100.000 đọc/ngày, 1.000 ghi/ngày | Mỗi lần chạy tốn ~2-3 lần đọc + 1-2 lần ghi KV — chạy vài chục lần/ngày vẫn rất an toàn. |
| Rate limit xóa của cron-job.org | Tối đa 5 request/giây cho endpoint DELETE | Code tự chèn `250ms` nghỉ giữa mỗi lần xóa (`DELETE_THROTTLE_MS`) để không bao giờ vượt quá giới hạn này. |

**Nếu bạn có rất nhiều job cần dọn một lần** (ví dụ hàng trăm job cùng lúc): thay vì tăng
`maxDeletesPerRun` vượt quá 45 (sẽ lỗi do vượt giới hạn subrequest của Free plan), hãy:
- Để hệ thống tự chạy nhiều ngày liên tiếp (mỗi ngày dọn tối đa 45 job), hoặc
- Vào Cloudflare dashboard tăng tần suất Cron Trigger tạm thời (ví dụ mỗi giờ) cho đến khi dọn hết, hoặc
- Nâng cấp Worker lên **Paid plan** ($5/tháng) — khi đó subrequest lên tới 10.000/lần gọi, bạn có thể sửa `FREE_TIER_SUBREQUEST_SAFETY_CAP` trong `src/cleaner.ts` thành số lớn hơn.

## Cấu trúc project

```
cron-job-org-cleaner/
├── wrangler.jsonc          # Cấu hình Worker: KV, cron trigger
├── package.json            # Mô tả 2 secret cho nút Deploy to Cloudflare
├── .dev.vars.example       # Mẫu biến môi trường cho local dev
├── src/
│   ├── index.ts            # Router HTTP + xử lý scheduled (cron)
│   ├── cronjob-api.ts       # Client gọi REST API cron-job.org
│   ├── cleaner.ts           # Logic lọc & xóa job, có giới hạn an toàn Free plan
│   └── ui.ts                # Dashboard HTML/JS (nhúng thẳng, không cần build step)
```

## Bảo mật

- Toàn bộ endpoint `/api/*` yêu cầu header `Authorization: Bearer <ADMIN_TOKEN>`.
- `CRON_JOB_ORG_API_KEY` và `ADMIN_TOKEN` được lưu dưới dạng **Worker secret**, không nằm trong code
  hay repo — an toàn khi để repo public.
- Dashboard lưu token bạn nhập vào `localStorage` của trình duyệt (chỉ trên máy bạn) để khỏi phải
  gõ lại — có thể xóa bằng cách xóa localStorage của domain Worker.

## Tài liệu tham khảo

- cron-job.org REST API: https://docs.cron-job.org/rest-api.html
- Cloudflare Workers — giới hạn Free/Paid: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers — pricing: https://developers.cloudflare.com/workers/about/pricing
- Deploy to Cloudflare buttons: https://developers.cloudflare.com/workers/platform/deploy-buttons/
