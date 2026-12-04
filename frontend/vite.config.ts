import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

/**
 * 本機開發用：讓 `npm run dev` 也能執行 api/*.ts（Vercel Serverless Functions）。
 * 正式環境由 Vercel 直接執行 api/ 資料夾，不會用到這段（apply: 'serve' 只在開發伺服器生效）。
 *
 * 只模擬這個專案用到的部分：req.query、JSON req.body、res.status().json()／send()。
 */
function localVercelApi(): Plugin {
  return {
    name: 'local-vercel-api',
    apply: 'serve',
    configureServer(server) {
      // 把 .env／.env.local 的變數（包含沒有 VITE_ 前綴的伺服器端金鑰）放進 process.env，
      // 只存在於本機開發伺服器這個 Node 行程，不會打包進前端。
      const env = loadEnv(server.config.mode, server.config.root, '');
      for (const [k, v] of Object.entries(env)) {
        if (process.env[k] === undefined) process.env[k] = v;
      }
      // 讓 api/*.ts 知道自己跑在本機開發伺服器（place-photo 會允許來自本機的未登入測試請求）
      process.env.PUZZLEME_LOCAL_API = '1';

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const match = url.pathname.match(/^\/api\/([\w-]+)$/);
        if (!match) return next();
        const file = path.join(server.config.root, 'api', `${match[1]}.ts`);
        if (!fs.existsSync(file)) return next();

        try {
          let body: unknown = undefined;
          if (req.method !== 'GET' && req.method !== 'HEAD') {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(chunk as Buffer);
            const raw = Buffer.concat(chunks).toString('utf8');
            body = raw && /json/.test(req.headers['content-type'] ?? '') ? JSON.parse(raw) : raw;
          }
          const vreq = Object.assign(req, { query: Object.fromEntries(url.searchParams), body });
          const vres = Object.assign(res, {
            status(code: number) {
              res.statusCode = code;
              return vres;
            },
            json(obj: unknown) {
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify(obj));
              return vres;
            },
            send(data: unknown) {
              res.end(typeof data === 'string' ? data : JSON.stringify(data));
              return vres;
            },
          });
          const mod = await server.ssrLoadModule(file);
          await mod.default(vreq, vres);
        } catch (e) {
          console.error(`[local-vercel-api] ${url.pathname} 失敗`, e);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: 'local api error' }));
          }
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localVercelApi()],
  server: {
    port: Number(process.env.PORT) || 5173,
    host: '0.0.0.0'
  }
});
