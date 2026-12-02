# Redis (dùng chung)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Redis cho **dữ liệu sống ngắn** của các service: hiện là **mã OTP khi đổi mật khẩu** (user-service, hết hạn 5 phút) và
giới hạn số lần gửi mã. Không lưu xuống đĩa: mọi khoá đều có hạn vài phút / giờ, Redis khởi động lại thì mất cũng không sao
(người dùng chỉ cần xin mã mới).

| | |
|---|---|
| Container | `toolbox-redis` trong mạng Docker dùng chung (cùng mạng với `postgres`), service gọi `toolbox-redis:6379`. Tên riêng để không trùng container `redis` của dự án khác |
| Cổng | Không mở ra ngoài (không có `ports`) |
| Mật khẩu | `REDIS_PASSWORD` (bắt buộc), service nào dùng thì đặt cùng giá trị |
| Bộ nhớ | `maxmemory 64mb`, đầy thì xoá khoá sắp hết hạn trước (`volatile-ttl`) |
| Deploy | Tay, một lần (giống `postgres/`) |

## Cài trên VPS (một lần)

Chép thư mục `redis/` lên VPS (vd. `/home/ubuntu/app/toolbox-redis`), rồi trong thư mục đó:

```bash
# Tên mạng Docker dùng chung = mạng của container postgres
SHARED_NETWORK=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' postgres | awk '{print $1}')
REDIS_PASSWORD=$(openssl rand -hex 24)
printf 'SHARED_NETWORK=%s\nREDIS_PASSWORD=%s\n' "$SHARED_NETWORK" "$REDIS_PASSWORD" > .env
chmod 600 .env
docker compose -p toolbox-redis up -d
echo "REDIS_PASSWORD: $REDIS_PASSWORD"     # đặt giá trị này vào GitHub secret REDIS_PASSWORD
```

Kiểm tra: `docker ps --format 'table {{.Names}}\t{{.Ports}}' | grep redis` phải ghi `toolbox-redis   6379/tcp`
(không có `->`: không chiếm cổng của máy chủ, chạy chung VPS với Redis khác vẫn được).
`docker exec toolbox-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping'` → `PONG`.

Sau đó thêm GitHub secret **`REDIS_PASSWORD`** (cùng giá trị) rồi deploy lại user-service.

## Khoá đang dùng

| Khoá | Hạn | Service | Nội dung |
|---|---|---|---|
| `pwchange:{userId}` | 5 phút | user-service | Yêu cầu đổi mật khẩu đang chờ: bản băm mã OTP, bản băm BCrypt mật khẩu mới, số lần nhập sai |
| `pwchange:cooldown:{userId}` | 60 giây | user-service | Chặn xin mã mới quá nhanh |
| `pwchange:hourly:{userId}` | 1 giờ | user-service | Đếm số lần xin mã trong giờ (tối đa 5) |

Xem nhanh: `docker exec -it toolbox-redis sh -c 'redis-cli -a "$REDIS_PASSWORD" --no-auth-warning --scan --pattern "pwchange:*"'`.
