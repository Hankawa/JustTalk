import sys, os, pyarrow.parquet as pq
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
t = pq.read_table(src); print(t.schema.names, t.num_rows)
n = 0
for r in t.to_pylist():
    a = r["audio"]; name = os.path.basename(a["path"] or f"{n}.wav")
    meta = "_".join(str(r.get(k)) for k in t.schema.names if k != "audio")
    safe = "".join(c if c.isalnum() or c in "-_." else "-" for c in meta)[:110]
    open(os.path.join(out, f"{safe}__{os.path.basename(name)}"), "wb").write(a["bytes"]); n += 1
