// 관계도 PNG·PDF 내려받기: cytoscape 그림 위에 제목 줄을 얹어 한 장으로 만든다(jsPDF 기본 글꼴에 한글이 없어 제목도 그림으로 넣는다)

// 파일 이름에 쓸 수 없는 글자를 바꾸고 너무 길면 자른다
export function exportFileName(parts: string[], ext: "png" | "pdf"): string {
  const base = parts.filter(Boolean).join("_").replace(/[\\/:*?"<>|\n\r\t]/g, "_").replace(/\s+/g, " ").trim().slice(0, 150);
  return `${base}.${ext}`;
}

// 그림(w×h)을 종이(pageW×pageH, 여백 margin) 안에 비율을 지켜 가운데 놓는다. 단위는 종이 단위(mm)
export function fitPage(w: number, h: number, pageW: number, pageH: number, margin: number) {
  const s = Math.min((pageW - 2 * margin) / w, (pageH - 2 * margin) / h);
  const iw = w * s, ih = h * s;
  return { x: (pageW - iw) / 2, y: (pageH - ih) / 2, w: iw, h: ih };
}

type Colors = { bg: string; ink: string; muted: string; font: string };

// 관계도 전체(화면 밖 부분 포함)를 2배 해상도로 그리고 위에 제목·설명 줄을 붙인 캔버스
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function composeCanvas(cy: any, title: string, sub: string, c: Colors): Promise<HTMLCanvasElement> {
  // 관계가 아주 많은 법령은 그림이 너무 커지지 않게 긴 변을 6,000px로 줄인다(브라우저 캔버스 한도 안)
  const uri: string = cy.png({ output: "base64uri", full: true, scale: 2, bg: c.bg, maxWidth: 6000, maxHeight: 6000 });
  const img = new Image();
  await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error("관계도 그림을 만들지 못했습니다")); img.src = uri; });
  const pad = 40, head = 120;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(img.width + 2 * pad, 1400);
  canvas.height = img.height + head + pad;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = "top";
  ctx.fillStyle = c.ink;
  ctx.font = `700 40px ${c.font}`;
  ctx.fillText(title, pad, 30);
  ctx.fillStyle = c.muted;
  ctx.font = `400 24px ${c.font}`;
  ctx.fillText(sub, pad, 82);
  ctx.drawImage(img, (canvas.width - img.width) / 2, head);
  return canvas;
}

function download(url: string, file: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = file;
  a.click();
}

function saveBlob(blob: Blob, file: string) {
  const url = URL.createObjectURL(blob);
  download(url, file);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function savePng(canvas: HTMLCanvasElement, file: string) {
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  if (!blob) throw new Error("PNG를 만들지 못했습니다");
  saveBlob(blob, file);
}

// A4 한 장(그림이 크면 A3)에 넣는다. 가로가 긴 그림은 가로 방향 종이를 쓴다. jsPDF는 누를 때만 불러온다
export async function savePdf(canvas: HTMLCanvasElement, file: string) {
  const { jsPDF } = await import("jspdf");
  const landscape = canvas.width >= canvas.height;
  const format = Math.max(canvas.width, canvas.height) > 4000 ? "a3" : "a4";
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "mm", format });
  const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
  const r = fitPage(canvas.width, canvas.height, pw, ph, 8);
  doc.addImage(canvas, "PNG", r.x, r.y, r.w, r.h, undefined, "FAST");
  saveBlob(doc.output("blob"), file);
}
