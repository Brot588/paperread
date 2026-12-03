import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * pdf.js 需要 cmaps / standard_fonts 才能正确解码中日韩字体与标准字体。
 * 这些文件随 pdfjs-dist 一起安装，构建前同步到 public/，不纳入版本库。
 */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const from = join(root, "node_modules", "pdfjs-dist");
const to = join(root, "public");

if (!existsSync(from)) {
  console.error("找不到 pdfjs-dist，请先执行 npm install");
  process.exit(1);
}

for (const name of ["cmaps", "standard_fonts"]) {
  const source = join(from, name);
  const target = join(to, name);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(source, target, { recursive: true });
  console.log(`同步 ${name} -> public/${name}`);
}
