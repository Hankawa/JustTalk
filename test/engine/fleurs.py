# python -I test/engine/fleurs.py .lab/data/fleurs <how many> <fleurs config…>, e.g. 40 ar_eg tr_tr
# Streams the first N recordings of each FLEURS dev set, and its transcript list, without keeping the whole archive.
import sys, os, tarfile, urllib.request
root = sys.argv[1]; N = int(sys.argv[2]); cfgs = sys.argv[3:]
base = 'https://huggingface.co/datasets/google/fleurs/resolve/main/data/'
for c in cfgs:
    tsv = os.path.join(root, c + '.tsv')
    if not os.path.exists(tsv):
        urllib.request.urlretrieve(base + c + '/dev.tsv', tsv)
    d = os.path.join(root, c, 'dev'); os.makedirs(d, exist_ok=True)
    have = len([f for f in os.listdir(d) if f.endswith('.wav')])
    if have >= N: print(c, 'have', have, flush=True); continue
    n = 0
    with urllib.request.urlopen(base + c + '/audio/dev.tar.gz') as r, tarfile.open(fileobj=r, mode='r|gz') as t:
        for m in t:
            if not m.isfile() or not m.name.endswith('.wav'): continue
            open(os.path.join(d, os.path.basename(m.name)), 'wb').write(t.extractfile(m).read())
            n += 1
            if n >= N: break
    print(c, n, flush=True)
