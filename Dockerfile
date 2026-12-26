FROM node:26-alpine

WORKDIR /app

RUN npm install -g pnpm@10

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm build

EXPOSE 4321

# Solo sirve los estáticos de dist: el adaptador es el de Vercel (ver README)
CMD ["pnpm", "serve:static"]
