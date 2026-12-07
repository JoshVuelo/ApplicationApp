"""Turns a cover letter PDF exported from the dashboard design into the "letter base":
the same page with only the header (name, headline, contact, personal info, photo, flags).
The subject, body, closing and signature are removed from the content stream (not just
covered), so ATS text extraction never sees old letter text.

Usage: python3 scripts/make_letter_base.py "Cover letter.pdf" letter-base.pdf
Upload the result on the dashboard's Settings page under "Apply automation".

The cut line is in the export's CSS-pixel space (1 px = 0.75 pt), measured from the top.
Everything at or below CUT_PX (the subject line starts at ~293 px) is dropped.
"""
import sys

from pypdf import PdfReader, PdfWriter
from pypdf.generic import ContentStream, NameObject

CUT_PX = 280


def strip(src: str, dst: str) -> None:
    reader = PdfReader(src)
    page = reader.pages[0]
    cs = ContentStream(page.get_contents(), reader)
    out, block, drop_block, skip_fill = [], [], False, False
    removed_text = removed_rules = 0
    for operands, op in cs.operations:
        if op == b"BT":
            block, drop_block = [(operands, op)], False
            continue
        if block:
            block.append((operands, op))
            if op == b"Tm" and float(operands[5]) >= CUT_PX:
                drop_block = True
            if op == b"ET":
                if drop_block:
                    removed_text += 1
                else:
                    out.extend(block)
                block = []
            continue
        if op == b"re" and float(operands[1]) >= CUT_PX and float(operands[3]) <= 2:
            skip_fill, removed_rules = True, removed_rules + 1
            continue
        if skip_fill and op == b"f":
            skip_fill = False
            continue
        out.append((operands, op))
    cs.operations = out
    page[NameObject("/Contents")] = cs
    writer = PdfWriter()
    writer.add_page(page)
    writer.write(dst)
    print(f"removed {removed_text} text blocks and {removed_rules} rules -> {dst}")


if __name__ == "__main__":
    strip(sys.argv[1], sys.argv[2])
