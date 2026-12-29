"""Read the BAR Rapid package index without loading all assets into memory."""

import gzip


def rapid_files(package):
    pool = package.parent.parent / "pool"
    with gzip.open(package) as f:
        while size := f.read(1):
            path = f.read(size[0]).decode()
            digest = f.read(16).hex()
            f.read(8)  # CRC and uncompressed size
            yield path, pool / digest[:2] / (digest[2:] + ".gz")
