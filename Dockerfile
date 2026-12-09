# syntax=docker/dockerfile:1
FROM node:22.23.4-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates ffmpeg g++ make nginx openssl python3 \
    && rm -rf /var/lib/apt/lists/* \
    && addgroup --system www \
    && adduser --system --ingroup www --home /www --shell /usr/sbin/nologin www

RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm --no-update-notifier --no-fund --global install pnpm@10.6.1 pm2@6.0.14

WORKDIR /app
COPY . .
COPY var/docker/nginx.conf /etc/nginx/nginx.conf
RUN --mount=type=secret,id=proxy_ca \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    pnpm install --frozen-lockfile

ARG NEXT_PUBLIC_VERSION=local
ARG NEXT_PUBLIC_BACKEND_URL
ARG NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY=/uploads
ARG STORAGE_PROVIDER=local
ENV NEXT_PUBLIC_VERSION=$NEXT_PUBLIC_VERSION \
    NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY=$NEXT_PUBLIC_UPLOAD_STATIC_DIRECTORY \
    STORAGE_PROVIDER=$STORAGE_PROVIDER \
    NEXT_TELEMETRY_DISABLED=1
RUN NODE_OPTIONS=--max-old-space-size=4096 pnpm run build

ENV NODE_ENV=production \
    NEXT_PUBLIC_BACKEND_URL=${NEXT_PUBLIC_BACKEND_URL:-http://localhost:4007/api}
EXPOSE 5000
CMD ["sh", "-ec", "pnpm exec prisma db push --skip-generate --schema ./libraries/nestjs-libraries/src/database/prisma/schema.prisma && nginx && exec pm2-runtime start var/docker/ecosystem.json"]
