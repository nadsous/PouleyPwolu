"""Recrée les documents de test du lecteur (pip install python-docx openpyxl reportlab pypdf pymupdf). Aucun contenu réel."""
import io
import struct
import zipfile
import zlib
from datetime import date, datetime
from pathlib import Path

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor
from openpyxl import Workbook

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


def sheet():
    book = Workbook()
    one = book.active
    one.title = 'Ponte'
    for row in [['Jour', 'Œufs', 'Taux', 'Prix'], [date(2026, 3, 14), 1234.5, 0.125, '=B2*2'], [date(2026, 3, 15), 7, 1, None]]:
        one.append(row)
    for y in (2, 3):
        one.cell(y, 1).number_format = 'dd/mm/yyyy'
        one.cell(y, 3).number_format = '0.0%'
    one['A5'] = 'Fusion'
    one.merge_cells('A5:C6')
    book.create_sheet('Été')['B2'] = 'Seule'
    book.save(HERE / 'ponte.xlsx')


NS = ' '.join(f'xmlns:{k}="urn:oasis:names:tc:opendocument:xmlns:{v}:1.0"' for k, v in {
    'office': 'office', 'style': 'style', 'text': 'text', 'table': 'table', 'draw': 'drawing', 'fo': 'xsl-fo-compatible', 'svg': 'svg-compatible'}.items()) + ' xmlns:xlink="http://www.w3.org/1999/xlink"'


def opendocument(name, kind, styles, body, files=()):
    content = f'<?xml version="1.0" encoding="UTF-8"?><office:document-content {NS}><office:automatic-styles>{styles}</office:automatic-styles><office:body>{body}</office:body></office:document-content>'
    with zipfile.ZipFile(HERE / name, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('mimetype', 'application/vnd.oasis.opendocument.' + kind, zipfile.ZIP_STORED)
        z.writestr('content.xml', content)
        for path, data in files:
            z.writestr(path, data)


def odt():
    styles = """<style:style style:name="G" style:family="text"><style:text-properties fo:font-weight="bold" fo:color="#c02020"/></style:style>
<style:style style:name="C" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/></style:style>
<style:style style:name="B" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #000000"/></style:style>
<text:list-style style:name="L"><text:list-level-style-number text:level="1" style:num-format="1"/><text:list-level-style-bullet text:level="2" text:bullet-char="•"/></text:list-style>"""
    cell = lambda t, more='': f'<table:table-cell table:style-name="B"{more}><text:p>{t}</text:p></table:table-cell>'
    body = f"""<office:text><text:h text:outline-level="1">Été au poulailler</text:h><text:p text:style-name="C">Un <text:span text:style-name="G">gros</text:span> œuf<text:s text:c="2"/>doré</text:p>
<text:list text:style-name="L"><text:list-item><text:p>Un</text:p><text:list><text:list-item><text:p>Détail</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Deux</text:p></text:list-item></text:list>
<table:table><table:table-row>{cell('Large', ' table:number-columns-spanned="2"')}<table:covered-table-cell/></table:table-row><table:table-row>{cell('a')}{cell('b')}</table:table-row></table:table>
<text:p><draw:frame svg:width="2cm" svg:height="1cm"><draw:image xlink:href="Pictures/a.png"/></draw:frame><draw:frame><draw:image xlink:href="https://traceur.example/p.png"/></draw:frame></text:p>
<text:p><text:a xlink:href="https://example.com/">lien</text:a></text:p></office:text>"""
    opendocument('ete.odt', 'text', styles, body, [('Pictures/a.png', png(20, 10, (21, 101, 216)).read())])


def ods():
    value = lambda v, t: f'<table:table-cell office:value-type="float" office:value="{v}"><text:p>{t}</text:p></table:table-cell>'
    word_ = lambda t, more='': f'<table:table-cell office:value-type="string"{more}><text:p>{t}</text:p></table:table-cell>'
    body = f"""<office:spreadsheet><table:table table:name="Ponte"><table:table-row>{word_('Œufs')}{word_('Large', ' table:number-columns-spanned="2"')}<table:covered-table-cell/></table:table-row>
<table:table-row>{value(12.5, '12,5')}<table:table-cell table:number-columns-repeated="1"/>{word_('fin')}</table:table-row><table:table-row table:number-rows-repeated="1048000"><table:table-cell table:number-columns-repeated="16384"/></table:table-row></table:table>
<table:table table:name="Été"><table:table-row>{word_('Seule')}</table:table-row></table:table></office:spreadsheet>"""
    opendocument('ponte.ods', 'spreadsheet', '', body)


def pdf():
    from pypdf import PdfReader, PdfWriter
    from reportlab.lib.utils import ImageReader
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen.canvas import Canvas
    import pymupdf
    pdfmetrics.registerFont(TTFont('Onest', HERE.parents[2] / 'engine/extension/sidebar/Onest-Regular.ttf'))
    c = Canvas(str(HERE / 'guide.pdf'), pagesize=(420, 595), invariant=1)
    c.setTitle('Guide du poulailler')
    for i, (title, line) in enumerate([('Bien démarrer', 'Le maïs doré près de la clôture.'), ('Les œufs', 'Compter les œufs chaque matin.'), ('Le renard', 'Fermer la porte à la nuit tombée.')]):
        c.bookmarkPage(f'p{i}')
        c.addOutlineEntry(title, f'p{i}', level=1 if i == 1 else 0)
        c.setFont('Onest', 24)
        c.drawString(40, 520, title)
        c.setFont('Helvetica', 12)
        c.drawString(40, 490, line)
        c.setFont('Times-Italic', 12)
        c.drawString(40, 470, 'En italique, avec une police du système.')
        if i == 0:
            c.setFillColorRGB(.08, .4, .85)
            c.rect(40, 380, 120, 60, fill=1, stroke=0)
            c.setFillColorCMYK(0, .12, 1, 0)
            c.circle(230, 410, 30, fill=1, stroke=1)
            c.linearGradient(280, 380, 380, 380, ('#ef3e36', '#ffe100'), extend=False)
            c.setFillColorRGB(0, 0, 0)
            c.setFont('Onest', 12)
            c.drawString(40, 340, 'Vers le site')
            c.linkURL('https://example.com/guide', (40, 335, 120, 352))
            c.drawString(160, 340, 'Vers le renard')
            c.linkRect('', 'p2', (160, 335, 260, 352))
            c.drawImage(ImageReader(png(40, 20, (239, 62, 54))), 40, 240, 120, 60)
            c.saveState()
            c.translate(300, 250)
            c.rotate(30)
            c.drawString(0, 0, 'De travers')
            c.restoreState()
        c.showPage()
    c.save()
    for name, algorithm in [('rc4', 'RC4-128'), ('aes128', 'AES-128'), ('aes256', 'AES-256')]:
        w = PdfWriter(clone_from=PdfReader(HERE / 'guide.pdf'))
        w.encrypt('poule' if name != 'rc4' else '', 'coq', algorithm=algorithm)
        w.write(HERE / f'guide-{name}.pdf')
    # Police CFF intégrée (Nimbus Sans, fournie par MuPDF).
    doc = pymupdf.open()
    page = doc.new_page(width=200, height=80)
    writer = pymupdf.TextWriter(page.rect)
    writer.append((10, 45), 'Poule été', font=pymupdf.Font('helv'), fontsize=24)
    writer.write_text(page)
    doc.subset_fonts()
    doc.save(HERE / 'cff.pdf', garbage=3, deflate=True)
    # Table xref en flux et objets rangés dans des flux.
    pymupdf.open(HERE / 'guide.pdf').save(HERE / 'guide-flux.pdf', use_objstms=1, garbage=3, deflate=True)


def text():
    (HERE / 'lettre.rtf').write_bytes(rb"""{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0 Calibri;}}{\colortbl;\red192\green32\blue32;}{\*\generator Secret;}
{\pard\outlinelevel0\b\fs36 L'\'e9t\'e9 au poulailler\par}
\pard\qc Un {\b\cf1 gros} \u339?uf \u8364\'80 et {\i pench\'e9}.\par
\pard Voir {\field{\*\fldinst HYPERLINK "https://example.com/"}{\fldrslt le site}}.\par
{\pict\pngblip 89504e47}
\trowd\cellx2000\cellx4000\pard\intbl a\cell b\cell\row
\trowd\cellx2000\cellx4000\pard\intbl c\cell d\cell\row
\pard Fin\par}""")
    (HERE / 'ponte.csv').write_bytes('Nom;Note;Œufs\r\n"Poule ""Rousse""";"deux\nlignes; ici";12,5\r\nBlanche;;7\r\n'.encode('cp1252'))


if __name__ == '__main__':
    word()
    sheet()
    odt()
    ods()
    text()
    pdf()
