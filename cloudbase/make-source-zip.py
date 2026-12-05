import os
import zipfile

root = r"E:\Deepseek\ai-learning-assistant\cloudbase"
fn = os.path.join(root, "functions", "knowseq-api")
target = os.path.join(root, "knowseq-api-source.zip")

files = ["index.js", "package.json", "scf_bootstrap"]
with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as z:
    for name in files:
        path = os.path.join(fn, name)
        if name == "scf_bootstrap":
            info = zipfile.ZipInfo(name)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100755 << 16
            with open(path, "rb") as source:
                z.writestr(info, source.read())
        else:
            z.write(path, name)

with zipfile.ZipFile(target) as z:
    print([(i.filename, i.file_size, oct(i.external_attr >> 16)) for i in z.infolist()])
print("zip", os.path.getsize(target), "bytes")
