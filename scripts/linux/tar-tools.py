#!/usr/bin/env python3
"""Extrae y empaqueta tar.xz/tar.gz conservando permisos para Linux."""
import os
import sys
import tarfile

EXECUTABLES = {"SharIA", "install.sh", "uninstall.sh", "node", "ffmpeg", "ffprobe"}


def extract(archive, destination):
    os.makedirs(destination, exist_ok=True)
    with tarfile.open(archive, "r:*") as bundle:
        try:
            bundle.extractall(destination, filter="data")
        except TypeError:
            bundle.extractall(destination)


def pack(source, archive, top_name):
    if os.path.exists(archive):
        os.remove(archive)
    with tarfile.open(archive, "w:gz") as bundle:
        def add(full, arc):
            info = bundle.gettarinfo(full, arc)
            info.uid = 0
            info.gid = 0
            info.uname = ""
            info.gname = ""
            if info.isdir():
                info.mode = 0o755
                bundle.addfile(info)
                for name in sorted(os.listdir(full)):
                    add(os.path.join(full, name), arc + "/" + name)
            elif info.issym() or info.islnk():
                bundle.addfile(info)
            else:
                info.mode = 0o755 if os.path.basename(full) in EXECUTABLES else 0o644
                with open(full, "rb") as handle:
                    bundle.addfile(info, handle)

        add(source, top_name)


def main():
    if len(sys.argv) < 2:
        sys.exit("uso: tar-tools.py extract <archivo> <destino> | pack <carpeta> <archivo> <nombre>")
    command = sys.argv[1]
    if command == "extract" and len(sys.argv) == 4:
        extract(sys.argv[2], sys.argv[3])
    elif command == "pack" and len(sys.argv) == 5:
        pack(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        sys.exit("argumentos incorrectos")


if __name__ == "__main__":
    main()
