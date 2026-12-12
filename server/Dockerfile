ARG GO_VERSION=1.27.0
FROM golang:${GO_VERSION}-bookworm AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/server .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/cloud_import ./tools/cloud_import
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --no-create-home app
WORKDIR /app
COPY --from=builder /out/server /app/server
COPY --from=builder /out/cloud_import /app/cloud_import
ENV APP_ENV=prod TZ=Asia/Shanghai PROD_HTTP_ADDRESS=0.0.0.0:8080
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/app/server"]
