FROM node:22-slim
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
WORKDIR /app
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml tsconfig.json ./
COPY packages/ packages/
COPY apps/ apps/
COPY mocks/ mocks/
COPY generated/ generated/
COPY legacy/ legacy/
COPY scripts/ scripts/
RUN pnpm install --frozen-lockfile
RUN addgroup --system bridge && adduser --system --ingroup bridge bridge \
    && mkdir -p /app/.bridge && chown -R bridge:bridge /app/.bridge
USER bridge
ENV PORT=4710
ENV BRIDGE_HOME=/app/.bridge
EXPOSE 4710
CMD ["node", "--import", "tsx/esm", "packages/cli/src/bin.ts", "web", "--public-demo"]
