# syntax=docker/dockerfile:1

FROM node:26.14.0-alpine3.24@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f

ENV NODE_ENV=production
ENV PORT=11434

WORKDIR /app

COPY server.ts ./

EXPOSE 11434

HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=5 \
  CMD ["node", "--input-type=module", "-e", "const res = await fetch(`http://127.0.0.1:${process.env.PORT || '11434'}/health`); if (!res.ok) process.exit(1);"]

USER node

CMD ["node", "server.ts"]
