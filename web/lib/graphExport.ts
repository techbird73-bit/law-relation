// 관계도 PNG·PDF 내려받기: cytoscape가 그린 관계도 그림만 파일로 만든다(PDF는 그 그림 한 장을 종이에 넣는다)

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

// 관계도 전체(화면 밖 부분 포함)를 2배 해상도로 그린 캔버스. 제목·설명 없이 관계도만 담는다(11-25 사용자 요청)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function composeCanvas(cy: any, bg: string): Promise<HTMLCanvasElement> {
  // 관계가 아주 많은 법령은 그림이 너무 커지지 않게 긴 변을 6,000px로 줄인다(브라우저 캔버스 한도 안)
  const uri: string = cy.png({ output: "base64uri", full: true, scale: 2, bg, maxWidth: 6000, maxHeight: 6000 });
  const img = new Image();
  await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error("관계도 그림을 만들지 못했습니다")); img.src = uri; });
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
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
