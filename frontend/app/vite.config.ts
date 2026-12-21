import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// handoff/.env를 process.env에 채움(이미 정해진 환경 변수가 이김). 경로 변수는 handoff 폴더 기준 → 절대 경로.
//  backend/env.py와 같은 규칙. process.env에 넣어 두면 모델 다시 돌리기로 띄우는 파이썬도 같은 값을 받음.
const ROOT = path.resolve(__dirname, "../..");  // handoff/
const PATH_KEYS = ["DB_DIR", "STAFF_DATA_JS", "LAWFLOW_DATA", "LAWFLOW_DB", "LAWFLOW_BACKUP", "LAWS_DIR", "KB_DIR", "REFS_TITLES", "COMPLAINTS_FILE"];
function loadEnvFile(f = path.join(ROOT, ".env")) {
  if (fs.existsSync(f)) for (const raw of fs.readFileSync(f, "utf8").split("\n")) {
    const line = raw.split(" #")[0].trim(), i = line.indexOf("=");
    if (!line || line.startsWith("#") || i < 0) continue;
    const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    if (v && !(k in process.env)) process.env[k] = v;
  }
  for (const k of PATH_KEYS) { const v = process.env[k]; if (v && !path.isAbsolute(v)) process.env[k] = path.join(ROOT, v); }
}
loadEnvFile();

// 담당자 화면(12-05 plan_1205 조각 0).
// - 시연 묶음은 index.html을 두 번 눌러(file://) 연다. 크롬은 file://에서 type="module"·crossorigin을 막으므로(12-05 실측: 본문 0자)
//   한 파일 IIFE로 내고, 그 두 속성을 떼고 defer를 붙인다.
// - 규칙 파일(send.js·staff_core.js·hitl_core.js·demo_flow_core.js)과 저장 층(store_core.js)은 사본을 두지 않는다: site/staff 원본을 빌드 때 복사해 classic script로 부른다.
//   node 시험이 보는 파일과 화면이 쓰는 파일이 같아야 한다(반대검토_1205 위험 9).
// - 민원 자료(옛 data.js·lawflow DB 표)는 빌드에 넣지 않는다. 화면은 로그인 뒤 백엔드 /api/boot·/api/rows(민원별)로 받는다.
const STAFF = path.resolve(__dirname, "../staff");
const FONTS = path.resolve(__dirname, "../fonts");
const CORE = ["send.js", "staff_core.js", "hitl_core.js", "demo_flow_core.js", "store_core.js", "lawflow_rows.js"];  // store_core.js: 저장 층(12-05 조각 2), lawflow_rows.js: lawflow 표 → 화면 행(12-11)
const FONT_FILES = ["IBMPlexSansKR-Regular.ttf", "IBMPlexSansKR-Medium.ttf", "IBMPlexSansKR-SemiBold.ttf"];
// 데이터·API는 모두 백엔드(handoff/backend, FastAPI)가 냄: /api/*(로그인해야 자료를 줌). 개발 서버는 /api를 BACKEND_URL로 넘긴다.
//  백엔드 먼저 띄우기: cd handoff/backend && python -m uvicorn api.main:app --port 8774
const BACKEND = process.env.BACKEND_URL || "http://127.0.0.1:8774";

function staffFiles(): Plugin {
  let outDir = "dist";
  return {
    name: "staff-files",
    configResolved(c) { outDir = path.resolve(c.root, c.build.outDir); },
    // 개발 서버: 규칙 파일·글꼴을 그 이름으로 내준다(민원 자료는 백엔드 /api에서)
    configureServer(server) {
      // 12-09: 규칙 파일은 classic script라 HMR이 못 바꾼다 → 바뀌면 탭 전체 새로고침(옛 store + 새 화면이 섞여 백지 되던 것 막음)
      const cores = CORE.map((f) => path.join(STAFF, f));
      server.watcher.add(cores);
      server.watcher.on("change", (p) => { if (cores.includes(p)) server.ws.send({ type: "full-reload" }); });
      server.middlewares.use((req, res, next) => {
        const u = (req.url || "").split("?")[0].replace(/^\//, "");
        let f = "";
        if (CORE.includes(u)) f = path.join(STAFF, u);
        else if (u.startsWith("fonts/") && FONT_FILES.includes(u.slice(6))) f = path.join(FONTS, u.slice(6));
        if (!f || !fs.existsSync(f)) return next();
        res.setHeader("Content-Type", f.endsWith(".js") ? "text/javascript; charset=utf-8" : "font/ttf");
        if (f.endsWith(".js")) res.setHeader("Cache-Control", "no-store");
        fs.createReadStream(f).pipe(res);
      });
    },
    // 빌드: 원본 규칙 파일·글꼴 복사(민원 자료는 복사하지 않음)
    closeBundle() {
      for (const f of CORE) fs.copyFileSync(path.join(STAFF, f), path.join(outDir, f));
      fs.mkdirSync(path.join(outDir, "fonts"), { recursive: true });
      for (const f of FONT_FILES) fs.copyFileSync(path.join(FONTS, f), path.join(outDir, "fonts", f));
      // 민원 자료는 빌드에 넣지 않음(민원 글). 빌드판도 같은 주소의 백엔드 /api에서 받는다
    },
    // file://에서 열리게: module·crossorigin 떼고 defer
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        // API 켬 표시(store_core.js가 window.DEPT_API를 보고 서버에도 알림, 12-12). 12-21: 빌드판도 같은 주소의 백엔드 /api로만 자료를 받으므로 함께 붙임
        const api = html.replace("<head>", "<head>\n    <script>window.DEPT_API = true;</script>");
        if (!ctx.bundle) return api;  // 개발 서버는 module 그대로
        return api
          .replace(/<script type="module" crossorigin src=/g, "<script defer src=")
          .replace(/<link rel="stylesheet" crossorigin href=/g, '<link rel="stylesheet" href=');
      },
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), staffFiles()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  // 이 서버는 파일 감시 한도(ENOSPC)에 걸려 개발 서버가 뜨지 않음(12-05) → 폴링
  server: {
    watch: { usePolling: true, interval: 500 },
    // /api/*(로그인·흐름 동작·고치기·알림 SSE·모델 다시 돌리기)(민원 자료 /api/boot·/api/rows 포함)는 백엔드로. 쿠키는 같은 주소로 보이므로 그대로 붙음
    proxy: {
      "/api": { target: BACKEND, changeOrigin: false },
    },
  },
  build: {
    assetsInlineLimit: 0,
    modulePreload: false,
    rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
  },
});
