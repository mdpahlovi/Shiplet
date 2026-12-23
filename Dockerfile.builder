# syntax=docker/dockerfile:1

FROM moby/buildkit:latest AS buildkit

FROM alpine:latest

COPY --from=buildkit /usr/bin/buildctl /usr/local/bin/buildctl

ARG RAILPACK_VERSION=0.46.1

RUN apk add --no-cache git \
    && wget -qO- "https://github.com/railwayapp/railpack/releases/download/v${RAILPACK_VERSION}/railpack-v${RAILPACK_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
       | tar -xz -C /usr/local/bin railpack

RUN addgroup -g 1000 builder && adduser -D -u 1000 -G builder builder \
    && mkdir -p /workspace /tmp/railpack && chown -R builder:builder /workspace /tmp/railpack

USER builder
WORKDIR /workspace

# Pre-warm Railpack's internal /tmp/railpack/mise binary
RUN mkdir /tmp/warmup && echo '{"name":"warmup"}' > /tmp/warmup/package.json \
    && railpack prepare /tmp/warmup --plan-out /tmp/warmup/plan.json >/dev/null \
    && rm -rf /tmp/warmup

ENTRYPOINT []
