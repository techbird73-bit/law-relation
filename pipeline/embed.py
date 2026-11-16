# 조문을 bge-m3로 임베딩해 DB 밖 로컬 파일(반정밀도 numpy + 열쇠 목록)로 저장하는 스크립트. 중간 저장으로 끊겨도 이어서 한다
import argparse
import gzip
import json
import time
from pathlib import Path

import lawapi

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
OUT_DIR = lawapi.PROJECT_ROOT / "data" / "embeddings"
MODEL_ID = "BAAI/bge-m3"
MAX_TOKENS = 512   # 법령 조문 90%가 866자 안이다. 긴 조문은 앞부분(제목·첫 항)으로 대표한다
CHUNK = 50_000     # 이만큼마다 파일로 저장(이어서 하기 단위)


def load_model(device: str = "cuda"):
    """transformers 5.23의 병렬 가중치 읽기가 Python 3.15(Windows)에서 접근 위반으로 죽는다(실측).
    그래서 torch.load로 직접 읽어 XLMRobertaModel에 넣는다. 결과는 sentence-transformers와 같다(CLS 벡터, 정규화)."""
    import torch
    from huggingface_hub import snapshot_download
    from transformers import AutoConfig, AutoTokenizer, XLMRobertaModel
    path = snapshot_download(MODEL_ID, ignore_patterns=["onnx/*", "*.onnx", "colbert_linear.pt", "sparse_linear.pt", "imgs/*", "*.md"])
    sd = torch.load(Path(path) / "pytorch_model.bin", map_location="cpu", weights_only=True, mmap=False)
    model = XLMRobertaModel(AutoConfig.from_pretrained(path), add_pooling_layer=False)
    missing, _ = model.load_state_dict(sd, strict=False)
    if missing:
        raise RuntimeError(f"가중치 빠짐: {missing[:5]}")
    return AutoTokenizer.from_pretrained(path), model.half().to(device).eval()


def encode(tok, model, texts: list[str], batch: int = 32):
    """길이순으로 묶어 패딩 낭비를 줄이고, 원래 순서로 돌려준다. 반환: float16 numpy (n, 1024)."""
    import numpy as np
    import torch
    order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
    out = np.zeros((len(texts), model.config.hidden_size), dtype=np.float16)
    with torch.no_grad():
        for s in range(0, len(order), batch):
            idx = order[s:s + batch]
            b = tok([texts[i] for i in idx], padding=True, truncation=True, max_length=MAX_TOKENS, return_tensors="pt").to(model.device)
            v = torch.nn.functional.normalize(model(**b).last_hidden_state[:, 0].float(), dim=-1)
            out[idx] = v.half().cpu().numpy()
    return out


def article_texts(source: str):
    """(열쇠, 본문) 목록. 열쇠: [source, MST, article_key, 법령명, 제목]. 삭제·빈 조문과 옛 버전은 뺀다. 법령명은 넣지 않는다(같은 법 조문끼리 가까워지는 치우침 방지)."""
    keys, texts = [], []
    for line in gzip.open(PARSED / f"{source}.jsonl.gz", "rt", encoding="utf-8"):
        d = json.loads(line)
        law = d["law"]
        if law.get("현행여부") == "N":
            continue
        for a in d["articles"]:
            if a.get("삭제") or not a["본문"].strip():
                continue
            keys.append([source, law["MST"], a["article_key"], law["법령명"], a["제목"] or ""])
            texts.append(((a["제목"] or "") + "\n" + a["본문"]).strip())
    return keys, texts


def run(source: str, limit: int = 0):
    import numpy as np
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    keys, texts = article_texts(source)
    if limit:
        keys, texts = keys[:limit], texts[:limit]
    (OUT_DIR / f"{source}_keys.jsonl").write_text("\n".join(json.dumps(k, ensure_ascii=False) for k in keys) + "\n", encoding="utf-8")
    tok, model = load_model()
    t0 = time.time()
    for c in range(0, len(texts), CHUNK):
        part = OUT_DIR / f"{source}_{c // CHUNK:04d}.npy"
        if part.exists():
            continue  # 이어서 하기
        np.save(part, encode(tok, model, texts[c:c + CHUNK]))
        done = min(c + CHUNK, len(texts))
        rate = done / (time.time() - t0)
        print(f"[{source}] {done:,}/{len(texts):,} 조문, 초당 {rate:.0f}, 남은 시간 약 {(len(texts) - done) / rate / 60:.0f}분", flush=True)
    return len(texts)


def main():
    ap = argparse.ArgumentParser(description="조문 임베딩(bge-m3, 로컬 GPU)")
    ap.add_argument("--sources", default="law,admrul")
    ap.add_argument("--bench", type=int, default=0, help="이만큼만 시간을 재고 저장하지 않는다")
    args = ap.parse_args()
    if args.bench:
        import torch
        keys, texts = article_texts("law")
        tok, model = load_model()
        torch.cuda.synchronize()
        t = time.time()
        encode(tok, model, texts[:args.bench])
        torch.cuda.synchronize()
        dt = time.time() - t
        print(f"{args.bench:,}조문 {dt:.1f}초 → 초당 {args.bench / dt:.0f}, GPU 메모리 최대 {torch.cuda.max_memory_allocated() / 2**30:.1f}GB")
        return
    for s in args.sources.split(","):
        print(s, "완료", run(s), flush=True)


if __name__ == "__main__":
    main()
