"""Build the MMStatus COB required by BAR's energy conversion gadget."""
from pathlib import Path
from runpy import run_path

pack = Path(__file__).resolve().parents[1]
compiler = pack.parent / "zzz_eco_t3_energy_converter/source/build.py"
(pack / "scripts/zzz_pelagic_converter.cob").write_bytes(run_path(str(compiler))["build_converter_cob"]())
