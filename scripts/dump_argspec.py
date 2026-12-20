# SPDX-License-Identifier: AGPL-3.0-or-later
"""Знімає специфікацію опцій з argparse pdfCropMargins у pdfcropmargins/argspec.mjs."""
import json, sys
from pdfCropMargins.manpage_data import cmd_parser
out = []
for a in cmd_parser._actions:
    if a.dest in ("help", "version"):
        out.append({"dest": a.dest, "opts": a.option_strings, "kind": "exit0"}); continue
    out.append(dict(dest=a.dest, opts=a.option_strings, nargs=a.nargs,
                    type=a.type.__name__ if a.type else None, default=a.default,
                    choices=a.choices, kind=type(a).__name__))
sys.stdout.write("// SPDX-License-Identifier: GPL-3.0-or-later\n// Автоматично знято з argparse pdfCropMargins 2.2.1 (manpage_data.cmd_parser).\n"
                 "// Не редагувати вручну: dump_argspec.py\nexport const ARGSPEC = "
                 + json.dumps(out, ensure_ascii=False, indent=1) + ";\n")
