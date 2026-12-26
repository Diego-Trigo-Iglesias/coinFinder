# CoinFinder

Aplicación web para fotografiar monedas, identificarlas con IA y guardarlas en una colección. Avisa si la foto se parece a una moneda que ya está guardada.

**Producción:** https://coin-finder-neon.vercel.app (requiere iniciar sesión)

## Cómo funciona

1. Subes hasta 10 fotos o las haces con la cámara.
2. El servidor calcula un hash perceptual (dHash de 64 bits) de cada una y descarta las fotos idénticas del envío.
3. Gemini u OpenAI propone tipo, año, país, denominación, ceca y rareza.
4. Se compara con la colección por parecido visual y datos, y decides si guardarla.

Cada usuario ve y edita solo sus monedas.

### Monedas guardadas antes de separar por usuario

Al arrancar, la base de datos se migra sola y conserva todas las monedas. Las antiguas quedan sin dueño (`user_id` nulo) y no las ve nadie hasta asignarlas. El identificador está en el panel de Clerk, en **Users**:

```sql
UPDATE coins SET user_id = 'user_xxx' WHERE user_id IS NULL;
```

## Tecnologías

Astro (SSR) con adaptador de Vercel, Tailwind CSS, Clerk para el inicio de sesión, Turso/libSQL como base de datos y Sharp para las imágenes.

## Desarrollo

Necesitas Node.js 24 (Astro exige 22.23.4 o superior) y pnpm 10.

```bash
pnpm install
cp .env.example .env   # y rellena los valores
pnpm dev               # http://localhost:4321
```

| Variable | Uso |
| --- | --- |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Obligatorias. Autenticación con Clerk |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Obligatorias en producción (`VERCEL` o `NODE_ENV=production`), y la URL debe ser remota. En local se usa SQLite en `coins.db` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Análisis con Gemini (por defecto `gemini-flash-latest`) |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Alternativa si no hay clave de Gemini (por defecto `gpt-4o`) |

Sin clave de IA la aplicación funciona, pero guarda las monedas sin identificar.

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo |
| `pnpm check` | Comprobación de tipos |
| `pnpm test` | Tests con Vitest (usan su propia base de datos) |
| `pnpm build` | Compila para Vercel |

## Estructura

```
src/
├── config/          # Constantes y contenedor de dependencias
├── core/            # Modelos, repositorio y servicios (imagen, análisis, comparación)
├── infrastructure/  # Base de datos y caché
├── middleware.ts    # Todo exige sesión salvo utils/publicRoutes.ts
└── pages/           # Páginas y endpoints de /api
tests/               # Tests de comparación, rutas y API
```

## Despliegue

Vercel despliega `master` y usa pnpm (`pnpm-lock.yaml` tiene prioridad sobre `package-lock.json`). Si cambias dependencias, actualiza los dos ficheros.

El `Dockerfile` compila el proyecto, pero no sirve la aplicación completa: el adaptador es el de Vercel. Para ejecutarla en un contenedor habría que cambiarlo por `@astrojs/node`.
