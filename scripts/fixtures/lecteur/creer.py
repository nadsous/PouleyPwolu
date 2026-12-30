"""Recrée les documents de test du lecteur (pip install python-docx). Aucun contenu réel."""
import io
import struct
import zlib
from datetime import datetime
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

HERE = Path(__file__).parent


def png(width, height, color):
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    rows = (b'\0' + bytes(color) * width) * height
    return io.BytesIO(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))


def link(paragraph, text, url):
    node = OxmlElement('w:hyperlink')
    node.set(qn('r:id'), paragraph.part.relate_to(url, RT.HYPERLINK, is_external=True))
    run = paragraph.add_run(text)
    node.append(run._r)
    paragraph._p.append(node)


def word():
    doc = Document()
    doc.core_properties.author = 'PouleyPwolu'
    doc.core_properties.created = doc.core_properties.modified = datetime(2026, 1, 1)
    doc.add_heading('Le carnet du poulailler', 0)
    doc.add_heading('Une journée bien remplie', 1)
    p = doc.add_paragraph('Pouley a pondu ')
    p.add_run('trois œufs').bold = True
    p.add_run(' ce matin, ')
    p.add_run('sans se presser').italic = True
    p.add_run('. Le renard est ')
    p.add_run('reparti').underline = True
    p.add_run(' ')
    p.add_run('bredouille').font.strike = True
    p.add_run('. ')
    r = p.add_run('En rouge')
    r.font.color.rgb = RGBColor(0xC0, 0x20, 0x20)
    r.font.size = Pt(16)
    p.add_run(' et ')
    p.add_run('surligné').font.highlight_color = WD_COLOR_INDEX.YELLOW
    p.add_run('.')
    doc.add_paragraph('Au centre').alignment = WD_ALIGN_PARAGRAPH.CENTER
    doc.add_heading('À préparer', 2)
    for text, style in [('Du maïs', 'List Bullet'), ('Du blé', 'List Bullet 2'), ('De l’eau', 'List Bullet'), ('Ouvrir la porte', 'List Number'), ('Compter les poules', 'List Number')]:
        doc.add_paragraph(text, style=style)
    table = doc.add_table(3, 3, style='Table Grid')
    for i, cell in enumerate(c for row in table.rows for c in row.cells):
        cell.text = f'c{i}'
    table.cell(0, 0).merge(table.cell(0, 1)).text = 'Large'
    table.cell(1, 2).merge(table.cell(2, 2)).text = 'Haute'
    doc.add_paragraph()
    doc.add_picture(png(60, 30, (255, 225, 0)), width=Cm(4))
    p = doc.add_paragraph('Voir ')
    link(p, 'le site', 'https://example.com/guide')
    p.add_run(' ou ')
    link(p, 'un piège', 'javascript:alert(1)')
    doc.add_page_break()
    doc.add_paragraph('Seconde page.')
    doc.save(HERE / 'carnet.docx')


if __name__ == '__main__':
    word()
