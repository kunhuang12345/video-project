FROM node:20-alpine AS deps
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@8.3.1 --activate

COPY package.json pnpm-lock.yaml ./
COPY .npmrc ./
RUN --mount=type=cache,target=/root/.local/share/pnpm/store/v3 pnpm install --frozen-lockfile

FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@8.3.1 --activate
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_VIDEO_UPLOAD_MAX_BYTES
ENV NEXT_PUBLIC_VIDEO_UPLOAD_MAX_BYTES=$NEXT_PUBLIC_VIDEO_UPLOAD_MAX_BYTES

COPY package.json pnpm-lock.yaml ./
COPY .npmrc ./
COPY --from=deps /app/node_modules ./node_modules
COPY next.config.js tsconfig.json postcss.config.mjs eslint.config.mjs ./
COPY src ./src
COPY public ./public

RUN pnpm build
RUN pnpm prune --prod

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/public ./public
COPY --from=build /app/.next ./.next
COPY --from=build /app/next.config.js ./next.config.js

EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000", "-H", "0.0.0.0"]
