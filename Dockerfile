# --- build stage -------------------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app

# Install dependencies first so the layer is cached between source changes.
COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json vite.config.ts vitest.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY tests ./tests
COPY docs ./docs

# Type check and bundle.
RUN npm run build

# --- optional test stage: docker build --target test . ----------------------
FROM build AS test
RUN npm run test

# --- runtime stage -----------------------------------------------------------
FROM nginx:1.27-alpine AS runtime
LABEL org.opencontainers.image.title="FahrSim DE" \
      org.opencontainers.image.description="Driving simulator for the German practical driving test (Klasse B), set in Berlin" \
      org.opencontainers.image.licenses="MIT"

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
