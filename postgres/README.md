# PostgreSQL dùng chung

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Một PostgreSQL 17 (Docker) cho mọi service trên VPS. Mỗi service có **database và tài khoản (role) riêng**, không đọc
được database của service khác. Cài **một lần bằng lệnh**, chỉ cần file `docker-compose.yml`.

| Database / role | Service | `DB_PASSWORD` của service = |
|---|---|---|
| `users` | user-service (secret `USER_SERVICE_DB_PASSWORD` trên GitHub) | mật khẩu role `users` |
| `flashcard` | study-quiz (secret `STUDY_QUIZ_DB_PASSWORD` trên GitHub) | mật khẩu role `flashcard` |
| `filetransfer` | file-transfer | mật khẩu role `filetransfer` |
| `japanese` | japanese (secret `JAPANESE_DB_PASSWORD` trên GitHub) | mật khẩu role `japanese` |

```
container "postgres" (postgres:17-alpine)
 ├─ mạng Docker dùng chung (SHARED_NETWORK)  ← service nối tới jdbc:postgresql://postgres:5432/<database>
 └─ 127.0.0.1:5432        ← chỉ để DBeaver nối qua SSH tunnel; KHÔNG mở ra Internet
dữ liệu: volume Docker "postgres_pgdata"
sao lưu: cron 03:30 UTC mỗi ngày → ~/backups/postgres/<database>-<ngày>.dump, giữ 14 ngày
```

Bảng do từng service tự tạo khi khởi động (Hibernate `ddl-auto=update`).

## Cài đặt (một lần, trên VPS)

**1. Tạo file compose và chạy PostgreSQL**

```bash
mkdir -p ~/app/postgres && cd ~/app/postgres
cat > docker-compose.yml <<'EOF'
services:
  postgres:
    image: postgres:17-alpine
    container_name: postgres
    restart: unless-stopped
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-}
      TZ: UTC
    volumes:
      - pgdata:/var/lib/postgresql/data
    ports:
      - "127.0.0.1:5432:5432"
    networks: [shared]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d postgres"]
      interval: 5s
      timeout: 3s
      retries: 20
    shm_size: 128mb
    mem_limit: 768m
volumes:
  pgdata:
networks:
  shared:
    # The Docker network shared by postgres and every service. deploy-runtime.sh sets SHARED_NETWORK
    # (or reads it from the running "postgres" container); for a manual run put it in .env.
    external: true
    name: ${SHARED_NETWORK:?Set SHARED_NETWORK to the name of the shared Docker network}
EOF

export SHARED_NETWORK=toolbox                         # tên mạng Docker dùng chung (tuỳ chọn)
docker network create "$SHARED_NETWORK" 2>/dev/null || true
echo "SHARED_NETWORK=$SHARED_NETWORK" > .env              # để lần sau docker compose tự biết tên mạng
PG_PW=$(openssl rand -hex 16)
POSTGRES_PASSWORD=$PG_PW docker compose -p postgres up -d
echo "postgres: $PG_PW"
```

Mật khẩu chỉ cần lúc tạo lần đầu; sau đó `docker compose up` không cần đặt lại.

Script deploy của các service tự đọc tên mạng từ container `postgres` đang chạy, nên không cần đặt
`SHARED_NETWORK` cho chúng. Chỉ khi chạy lại `docker compose` trong thư mục này mới cần file `.env` ở trên
(VPS đã có mạng từ trước: ghi đúng tên mạng đang dùng, xem bằng `docker inspect -f '{{json .NetworkSettings.Networks}}' postgres`).

**2. Tạo database + role cho các service** (đợi ~5 giây cho PostgreSQL sẵn sàng)

```bash
for db in users flashcard filetransfer japanese; do
  pw=$(openssl rand -hex 16)
  docker exec postgres psql -U postgres -q \
    -c "CREATE ROLE $db LOGIN PASSWORD '$pw'" \
    -c "CREATE DATABASE $db OWNER $db" \
    -c "REVOKE ALL ON DATABASE $db FROM PUBLIC" && echo "$db: $pw"
done
```

**Chép lại các mật khẩu vừa in ra** (`postgres` ở bước 1 + các dòng ở bước 2) vào trình quản lý mật khẩu. Không lưu ở đâu trên VPS.

VPS đã cài từ trước, chỉ thêm database cho service mới (ví dụ `japanese`): chạy vòng lặp trên với `for db in japanese; do`,
rồi thêm tên database vào dòng `pg_dump` của crontab (bước 3).

**3. Sao lưu tự động mỗi ngày**

```bash
# Ubuntu tối giản (Oracle) chưa có cron
sudo apt update && sudo apt install -y cron && sudo systemctl enable --now cron
mkdir -p ~/backups/postgres && chmod 700 ~/backups/postgres
(crontab -l 2>/dev/null | grep -v 'pg_dump'; echo '30 3 * * * for db in users flashcard filetransfer japanese; do docker exec postgres pg_dump -U postgres -Fc $db > $HOME/backups/postgres/$db-$(date +\%F).dump; done; find $HOME/backups/postgres -name "*.dump" -mtime +14 -delete') | crontab -
```

**4. Kiểm tra**

```bash
docker ps --filter name=postgres                 # STATUS có (healthy)
docker exec postgres psql -U postgres -c '\l'    # có users, flashcard, filetransfer, japanese
crontab -l                                       # có dòng pg_dump
```

**5. Đặt `DB_PASSWORD` của từng service** bằng mật khẩu role tương ứng, rồi chạy lại service. Thứ tự:
user-service → study-quiz, file-transfer.

## Chuyển dữ liệu từ DB cũ (chỉ khi service đã từng chạy với container DB riêng)

Làm **sau bước 2, trước bước 5** (để Hibernate không tạo bảng rỗng trước):

```bash
for pair in user-service-db:users study-quiz-db:flashcard file-transfer-db:filetransfer; do
  c=${pair%%:*}; db=${pair##*:}
  if docker ps --format '{{.Names}}' | grep -qx "$c"; then
    docker exec "$c" pg_dump -U "$db" -Fc "$db" > "/tmp/$db.dump" \
      && docker exec -i postgres pg_restore -U postgres -d "$db" --no-owner --role="$db" < "/tmp/$db.dump" \
      && echo "moved $db"
    rm -f "/tmp/$db.dump"
  fi
done
docker exec postgres psql -U postgres -d users        -c 'drop table if exists flyway_schema_history'
docker exec postgres psql -U postgres -d filetransfer -c 'drop table if exists flyway_schema_history'
```

Container cũ đã bị xoá nhưng volume còn (`docker volume ls | grep pgdata`): chạy tạm container trên volume để xuất, vd.
`docker run -d --name old-db -v study-quiz_pgdata:/var/lib/postgresql/data postgres:17-alpine`, đợi vài giây,
`docker exec old-db pg_dump -U flashcard -Fc flashcard > /tmp/flashcard.dump`, `docker rm -f old-db`, rồi `pg_restore` như trên.
Chạy ổn rồi mới xoá container / volume cũ.

## Xem / sửa dữ liệu bằng DBeaver (qua SSH tunnel)

1. Cài [DBeaver Community](https://dbeaver.io/download/), *New Database Connection* → **PostgreSQL**.
2. Tab **Main**: Host `localhost`, Port `5432`, Database `postgres` + tích *Show all databases*,
   Username `postgres`, Password = mật khẩu `postgres`.
3. Tab **SSH**: tích *Use SSH Tunnel*, Host = IP VPS, Port `22`, User `ubuntu`, *Public Key* = file khoá SSH của VPS.
4. *Test Connection* → *Finish*. Bảng ở *Databases → flashcard → Schemas → public → Tables* (tab *Data* để xem).
5. Nên bật *Edit Connection → General → Read-only connection* cho kết nối chỉ để xem.

Không dùng DBeaver: `docker exec -it postgres psql -U postgres -d flashcard` ngay trên VPS.

## Thường dùng

| Việc | Lệnh (trên VPS) |
|---|---|
| Sao lưu ngay | `docker exec postgres pg_dump -U postgres -Fc flashcard > ~/backups/postgres/flashcard-manual.dump` |
| Chép bản sao lưu về máy (Windows) | `scp -r -i C:\duong-dan\khoa-ssh.key ubuntu@<IP-VPS>:backups/postgres D:\backup-postgres` |
| Khôi phục 1 database | `docker stop study-quiz` → `docker exec -i postgres pg_restore -U postgres -d flashcard --clean --if-exists --no-owner --role=flashcard < ~/backups/postgres/flashcard-<ngày>.dump` → `docker start study-quiz` |
| Đổi mật khẩu role | `docker exec postgres psql -U postgres -c "ALTER ROLE flashcard PASSWORD '<mới>'"`, rồi sửa `DB_PASSWORD` của service |
| Thêm database cho service mới | Như bước 2 với tên mới; thêm tên đó vào dòng cron sao lưu |
| Cập nhật bản vá 17.x | `cd ~/app/postgres && docker compose -p postgres pull && docker compose -p postgres up -d` (dữ liệu giữ nguyên) |

Nâng **major** (17 → 18) phải xuất / nạp lại bằng `pg_dump` / `pg_restore`, không đổi tag image trực tiếp.
