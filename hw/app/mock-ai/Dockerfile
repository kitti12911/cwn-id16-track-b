# mock-ai (SPEC section 4). Build context = app/ (see docker-compose.yml) so the problem adapters can be copied in.
FROM node:20-alpine
WORKDIR /app/mock-ai
COPY mock-ai/package.json mock-ai/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
# The adapters and the pure rule helpers they import (logprobs.ts builds the mock tokens); same paths as in the repo.
COPY web/problems /app/web/problems
COPY web/lib/rules /app/web/lib/rules
COPY mock-ai/server.ts ./
ENV NODE_ENV=production
USER node
CMD ["node_modules/.bin/tsx", "server.ts"]
