import type { TransaksiKeluar } from '@/types';
import { formatNamaPJ } from '@/types';
import { formatTanggalTandaTangan } from '@/lib/utils';

interface CachedLogoAsset {
  dataUrl: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}

let cachedLogo: CachedLogoAsset | null = null;

function parseLocalDate(dateStr?: string | null): Date {
  if (dateStr) {
    const clean = dateStr.slice(0, 10);
    const parts = clean.split('-');
    if (parts.length === 3) {
      const y = Number(parts[0]);
      const m = Number(parts[1]);
      const d = Number(parts[2]);
      if (!isNaN(y) && !isNaN(m) && !isNaN(d) && y > 1900) {
        return new Date(y, m - 1, d);
      }
    }
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function loadLogoBpsPng(): Promise<CachedLogoAsset | null> {
  if (cachedLogo) return cachedLogo;
  if (typeof window === 'undefined') return null;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = (err) => reject(err);
      image.src = '/images/logo-bps.svg';
    });

    // Rasio asli logo-bps.svg: 1381 x 1070 (~1.29:1), render tajam di resolusi tinggi
    const targetW = 552;
    const targetH = Math.round((targetW * (img.naturalHeight || 1070)) / (img.naturalWidth || 1381));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/png');
    cachedLogo = {
      dataUrl,
      bytes: dataUrlToUint8Array(dataUrl),
      width: targetW,
      height: targetH,
    };
    return cachedLogo;
  } catch (err) {
    console.warn('[SPB Document] Gagal memuat logo BPS untuk dokumen:', err);
    return null;
  }
}

export function buildSpbFilename(trx: TransaksiKeluar, ext: 'pdf' | 'docx'): string {
  const safeDoc = (trx.no_dokumen || 'SPB')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_');
  const safeTim = (trx.nama_tim || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 36);
  return `SPB_${safeDoc}${safeTim ? `_${safeTim}` : ''}.${ext}`;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Mengunduh Surat Permintaan Barang (SPB) dalam format PDF A4 vektor tajam,
 * persis format resmi BPS Kab. OKU Selatan (siap disisipi TTD scan & arsip digital).
 */
export async function downloadSpbPdf(
  trx: TransaksiKeluar,
  tanggalDokumen?: string
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }, logo] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    loadLogoBpsPng(),
  ]);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210 mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297 mm
  const marginL = 15;
  const marginR = 15;
  const contentWidth = pageWidth - marginL - marginR; // 180 mm

  const docDate = parseLocalDate(tanggalDokumen || trx.tanggal);
  const docYear = docDate.getFullYear() || new Date().getFullYear();
  const tglTtdText = formatTanggalTandaTangan(docDate);

  // ======================================================
  // 1. KOP SURAT RESMI BPS KAB. OKU SELATAN
  // ======================================================
  const kopTopY = 14;
  let textStartX = marginL;
  if (logo) {
    const logoH = 18.5;
    const logoW = logoH * (logo.width / logo.height);
    doc.addImage(logo.dataUrl, 'PNG', marginL, kopTopY, logoW, logoH);
    textStartX = marginL + logoW + 4.5;
  }

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(13.5);
  doc.text('BADAN PUSAT STATISTIK', textStartX, kopTopY + 5.2);
  doc.text('KABUPATEN OGAN KOMERING ULU SELATAN', textStartX, kopTopY + 10.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(31, 41, 55);
  doc.text('Jalan raya R.A Kartini KM. 3,5 Kecamatan Buay Rawan', textStartX, kopTopY + 15.2);

  const contactPrefix = 'Homepage: http://okuselatankab.bps.go.id   E-mail: ';
  const emailText = 'bps1608@bps.go.id';
  doc.text(contactPrefix, textStartX, kopTopY + 18.8);
  const emailX = textStartX + doc.getTextWidth(contactPrefix);
  doc.setTextColor(37, 99, 235);
  doc.text(emailText, emailX, kopTopY + 18.8);
  const emailW = doc.getTextWidth(emailText);
  doc.setDrawColor(37, 99, 235);
  doc.setLineWidth(0.2);
  doc.line(emailX, kopTopY + 19.3, emailX + emailW, kopTopY + 19.3);

  // Garis pemisah Kop Surat
  const kopLineY = kopTopY + 22.5;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.85);
  doc.line(marginL, kopLineY, pageWidth - marginR, kopLineY);

  // ======================================================
  // 2. NO & TAHUN (RATA KANAN)
  // ======================================================
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);

  const noVal = `: ${trx.no_dokumen || '-'}`;
  const tahunVal = `: ${docYear}`;
  const maxValW = Math.max(doc.getTextWidth(noVal), doc.getTextWidth(tahunVal));
  const labelW = 14;
  const metaRightX = pageWidth - marginR;
  const valX = metaRightX - maxValW;
  const labelX = valX - labelW;

  const metaY = kopLineY + 6.5;
  doc.text('No', labelX, metaY);
  doc.text(noVal, valX, metaY);
  doc.text('Tahun', labelX, metaY + 4.8);
  doc.text(tahunVal, valX, metaY + 4.8);

  // ======================================================
  // 3. JUDUL FORMULIR
  // ======================================================
  const titleY = metaY + 13.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('SURAT PERMINTAAN BARANG', pageWidth / 2, titleY, { align: 'center' });
  doc.text('ATK/CETAKAN/DLL', pageWidth / 2, titleY + 5.5, { align: 'center' });

  // ======================================================
  // 4. TIM PEMOHON
  // ======================================================
  const timY = titleY + 14.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(`Tim : ${trx.nama_tim || '-'}`, marginL, timY);

  // ======================================================
  // 5. TABEL RINCIAN BARANG (5 KOLOM + SUB-HEADER (1)-(5))
  // ======================================================
  const tableRows = (trx.items || []).map((item, idx) => [
    String(idx + 1),
    item.barang?.nama_barang || '-',
    item.barang?.satuan?.nama_satuan || '-',
    String(item.jumlah ?? 0),
    item.keterangan || '-',
  ]);

  autoTable(doc, {
    startY: timY + 3.8,
    margin: { left: marginL, right: marginR, top: 14, bottom: 14 },
    tableWidth: contentWidth,
    theme: 'grid',
    head: [
      [
        { content: 'No', styles: { halign: 'center' } },
        { content: 'Nama Barang', styles: { halign: 'left' } },
        { content: 'Satuan', styles: { halign: 'center' } },
        { content: 'Jumlah', styles: { halign: 'center' } },
        { content: 'Keterangan', styles: { halign: 'center' } },
      ],
      [
        { content: '(1)', styles: { halign: 'center', fontSize: 8.5, fillColor: [249, 250, 251], textColor: [55, 65, 81], cellPadding: { top: 1.2, bottom: 1.2, left: 1.5, right: 1.5 } } },
        { content: '(2)', styles: { halign: 'center', fontSize: 8.5, fillColor: [249, 250, 251], textColor: [55, 65, 81], cellPadding: { top: 1.2, bottom: 1.2, left: 1.5, right: 1.5 } } },
        { content: '(3)', styles: { halign: 'center', fontSize: 8.5, fillColor: [249, 250, 251], textColor: [55, 65, 81], cellPadding: { top: 1.2, bottom: 1.2, left: 1.5, right: 1.5 } } },
        { content: '(4)', styles: { halign: 'center', fontSize: 8.5, fillColor: [249, 250, 251], textColor: [55, 65, 81], cellPadding: { top: 1.2, bottom: 1.2, left: 1.5, right: 1.5 } } },
        { content: '(5)', styles: { halign: 'center', fontSize: 8.5, fillColor: [249, 250, 251], textColor: [55, 65, 81], cellPadding: { top: 1.2, bottom: 1.2, left: 1.5, right: 1.5 } } },
      ],
    ],
    body: tableRows.length > 0 ? tableRows : [['1', '-', '-', '0', '-']],
    styles: {
      font: 'helvetica',
      fontSize: 10,
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      valign: 'middle',
      cellPadding: { top: 2.8, bottom: 2.8, left: 3, right: 3 },
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [243, 244, 246],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      fontSize: 10,
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 },
    },
    columnStyles: {
      0: { cellWidth: 13, halign: 'center' },
      1: { cellWidth: 72, halign: 'left' },
      2: { cellWidth: 28, halign: 'center' },
      3: { cellWidth: 21, halign: 'center' },
      4: { cellWidth: 46, halign: 'center' },
    },
    rowPageBreak: 'avoid',
  });

  // ======================================================
  // 6. CATATAN DOKUMEN
  // ======================================================
  const tableEndY = (doc as any).lastAutoTable?.finalY || timY + 35;
  let cursorY = tableEndY + 7;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(9.5);
  doc.setTextColor(55, 65, 81);
  const noteLines: string[] = doc.splitTextToSize(`Catatan: ${trx.keterangan || '-'}`, contentWidth);
  doc.text(noteLines, marginL, cursorY);
  cursorY += noteLines.length * 4.5 + 8;

  // ======================================================
  // 7. BLOK TANDA TANGAN 2 KOLOM (ANTI TERPOTONG HALAMAN)
  // ======================================================
  const sigBlockHeight = 44;
  if (cursorY + sigBlockHeight > pageHeight - 14) {
    doc.addPage();
    cursorY = 22;
  }

  const leftCx = marginL + 37; // Pusat kolom kiri
  const rightCx = pageWidth - marginR - 37; // Pusat kolom kanan
  const adminName = 'Guspita Karleni, S.Si';
  const adminNip = 'NIP. 19970806 202521 2039';
  const pjName = formatNamaPJ(trx.penanggung_jawab) || '........................................';
  const pjNip = `NIP. ${trx.nip_pj || '....................................'}`;

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(tglTtdText, rightCx, cursorY, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Administrator Gudang', leftCx, cursorY + 5.2, { align: 'center' });
  doc.text('Penanggung Jawab', rightCx, cursorY + 5.2, { align: 'center' });

  // Ruang kosong ~22 mm agar leluasa ditempeli gambar TTD scan
  const sigNameY = cursorY + 29;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(adminName, leftCx, sigNameY, { align: 'center' });
  doc.text(pjName, rightCx, sigNameY, { align: 'center' });

  // Garis bawah nama pejabat
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  const adminNameW = doc.getTextWidth(adminName);
  doc.line(leftCx - adminNameW / 2, sigNameY + 1, leftCx + adminNameW / 2, sigNameY + 1);
  const pjNameW = doc.getTextWidth(pjName);
  doc.line(rightCx - pjNameW / 2, sigNameY + 1, rightCx + pjNameW / 2, sigNameY + 1);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.text(adminNip, leftCx, sigNameY + 5, { align: 'center' });
  doc.text(pjNip, rightCx, sigNameY + 5, { align: 'center' });

  doc.save(buildSpbFilename(trx, 'pdf'));
}

/**
 * Mengunduh Surat Permintaan Barang (SPB) dalam format Microsoft Word (.docx)
 * untuk pegawai/admin yang terbiasa menyisipkan gambar TTD scan lewat MS Word.
 */
export async function downloadSpbDocx(
  trx: TransaksiKeluar,
  tanggalDokumen?: string
): Promise<void> {
  const [docxLib, logo] = await Promise.all([
    import('docx'),
    loadLogoBpsPng(),
  ]);

  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    WidthType,
    AlignmentType,
    BorderStyle,
    VerticalAlign,
    ImageRun,
    ShadingType,
    UnderlineType,
  } = docxLib;

  const docDate = parseLocalDate(tanggalDokumen || trx.tanggal);
  const docYear = docDate.getFullYear() || new Date().getFullYear();
  const tglTtdText = formatTanggalTandaTangan(docDate);

  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const solidBorder = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
  const allBorders = {
    top: solidBorder,
    bottom: solidBorder,
    left: solidBorder,
    right: solidBorder,
  };
  const allNoBorders = {
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder,
  };

  // 1. KOP SURAT (Tabel 2 kolom tanpa border samping/atas, border bawah tebal)
  const kopBottomBorder = { style: BorderStyle.SINGLE, size: 18, color: '000000' };
  const kopCellBorders = {
    top: noBorder,
    left: noBorder,
    right: noBorder,
    bottom: kopBottomBorder,
  };

  const logoChildren = logo
    ? [
        new Paragraph({
          children: [
            new ImageRun({
              type: 'png',
              data: logo.bytes,
              transformation: {
                width: 82,
                height: Math.round((82 * logo.height) / logo.width),
              },
            }),
          ],
          spacing: { before: 0, after: 80 },
        }),
      ]
    : [new Paragraph('')];

  const kopTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
      bottom: kopBottomBorder,
    },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 1600, type: WidthType.DXA },
            borders: kopCellBorders,
            verticalAlign: VerticalAlign.CENTER,
            children: logoChildren,
          }),
          new TableCell({
            width: { size: 8606, type: WidthType.DXA },
            borders: kopCellBorders,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: 'BADAN PUSAT STATISTIK',
                    font: 'Tahoma',
                    size: 28, // 14pt
                    bold: true,
                    italics: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 60 },
                children: [
                  new TextRun({
                    text: 'KABUPATEN OGAN KOMERING ULU SELATAN',
                    font: 'Tahoma',
                    size: 28,
                    bold: true,
                    italics: true,
                    color: '000000',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 20 },
                children: [
                  new TextRun({
                    text: 'Jalan raya R.A Kartini KM. 3,5 Kecamatan Buay Rawan',
                    font: 'Arial',
                    size: 17, // 8.5pt
                    color: '1F2937',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { before: 0, after: 100 },
                children: [
                  new TextRun({
                    text: 'Homepage: http://okuselatankab.bps.go.id   E-mail: ',
                    font: 'Arial',
                    size: 17,
                    color: '1F2937',
                  }),
                  new TextRun({
                    text: 'bps1608@bps.go.id',
                    font: 'Arial',
                    size: 17,
                    color: '2563EB',
                    underline: { type: UnderlineType.SINGLE },
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // 2. NO & TAHUN (Tabel rata kanan)
  const metaTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { ...allNoBorders, insideHorizontal: noBorder, insideVertical: noBorder },
    rows: [
      new TableRow({
        children: [
          new TableCell({ width: { size: 6500, type: WidthType.DXA }, borders: allNoBorders, children: [new Paragraph('')] }),
          new TableCell({
            width: { size: 1000, type: WidthType.DXA },
            borders: allNoBorders,
            children: [
              new Paragraph({
                spacing: { before: 120, after: 30 },
                children: [new TextRun({ text: 'No', font: 'Arial', size: 20, bold: true })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 2706, type: WidthType.DXA },
            borders: allNoBorders,
            children: [
              new Paragraph({
                spacing: { before: 120, after: 30 },
                children: [new TextRun({ text: `: ${trx.no_dokumen || '-'}`, font: 'Arial', size: 20, bold: true })],
              }),
            ],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({ width: { size: 6500, type: WidthType.DXA }, borders: allNoBorders, children: [new Paragraph('')] }),
          new TableCell({
            width: { size: 1000, type: WidthType.DXA },
            borders: allNoBorders,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 120 },
                children: [new TextRun({ text: 'Tahun', font: 'Arial', size: 20, bold: true })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 2706, type: WidthType.DXA },
            borders: allNoBorders,
            children: [
              new Paragraph({
                spacing: { before: 0, after: 120 },
                children: [new TextRun({ text: `: ${docYear}`, font: 'Arial', size: 20, bold: true })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  // 3. TABEL RINCIAN BARANG (5 KOLOM, total 10206 DXA ≈ 180 mm)
  const colWidths = [740, 4080, 1580, 1190, 2616];
  const cellMargins = { top: 90, bottom: 90, left: 120, right: 120 };
  const subHeadMargins = { top: 40, bottom: 40, left: 80, right: 80 };

  const headerRow = new TableRow({
    tableHeader: true,
    children: [
      { label: 'No', align: AlignmentType.CENTER },
      { label: 'Nama Barang', align: AlignmentType.LEFT },
      { label: 'Satuan', align: AlignmentType.CENTER },
      { label: 'Jumlah', align: AlignmentType.CENTER },
      { label: 'Keterangan', align: AlignmentType.CENTER },
    ].map((col, i) =>
      new TableCell({
        width: { size: colWidths[i], type: WidthType.DXA },
        borders: allBorders,
        shading: { type: ShadingType.CLEAR, fill: 'F3F4F6' },
        margins: cellMargins,
        verticalAlign: VerticalAlign.CENTER,
        children: [
          new Paragraph({
            alignment: col.align,
            children: [new TextRun({ text: col.label, font: 'Arial', size: 20, bold: true })],
          }),
        ],
      })
    ),
  });

  const subHeaderRow = new TableRow({
    tableHeader: true,
    children: ['(1)', '(2)', '(3)', '(4)', '(5)'].map((num, i) =>
      new TableCell({
        width: { size: colWidths[i], type: WidthType.DXA },
        borders: allBorders,
        shading: { type: ShadingType.CLEAR, fill: 'F9FAFB' },
        margins: subHeadMargins,
        verticalAlign: VerticalAlign.CENTER,
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: num, font: 'Arial', size: 17, bold: true, color: '374151' })],
          }),
        ],
      })
    ),
  });

  const itemRows = (trx.items && trx.items.length > 0 ? trx.items : [{ id_barang: 0, jumlah: 0, keterangan: '-' }]).map(
    (item, idx) => {
      const cells = [
        { text: String(idx + 1), align: AlignmentType.CENTER },
        { text: (item as any).barang?.nama_barang || '-', align: AlignmentType.LEFT },
        { text: (item as any).barang?.satuan?.nama_satuan || '-', align: AlignmentType.CENTER },
        { text: String(item.jumlah ?? 0), align: AlignmentType.CENTER },
        { text: item.keterangan || '-', align: AlignmentType.CENTER },
      ];
      return new TableRow({
        cantSplit: true,
        children: cells.map((c, i) =>
          new TableCell({
            width: { size: colWidths[i], type: WidthType.DXA },
            borders: allBorders,
            margins: cellMargins,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: c.align,
                children: [new TextRun({ text: c.text, font: 'Arial', size: 20 })],
              }),
            ],
          })
        ),
      });
    }
  );

  const itemsTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, subHeaderRow, ...itemRows],
  });

  // 4. BLOK TANDA TANGAN 2 KOLOM (ruang kosong lega untuk disisipi TTD scan di MS Word)
  const adminName = 'Guspita Karleni, S.Si';
  const adminNip = 'NIP. 19970806 202521 2039';
  const pjName = formatNamaPJ(trx.penanggung_jawab) || '........................................';
  const pjNip = `NIP. ${trx.nip_pj || '....................................'}`;

  const signatureTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { ...allNoBorders, insideHorizontal: noBorder, insideVertical: noBorder },
    rows: [
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: 5103, type: WidthType.DXA },
            borders: allNoBorders,
            children: [
              new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: ' ', font: 'Arial', size: 20 })] }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: 'Administrator Gudang', font: 'Arial', size: 20, bold: true })],
              }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 60, after: 20 },
                children: [
                  new TextRun({
                    text: adminName,
                    font: 'Arial',
                    size: 20,
                    bold: true,
                    underline: { type: UnderlineType.SINGLE },
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: adminNip, font: 'Arial', size: 18 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 5103, type: WidthType.DXA },
            borders: allNoBorders,
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: tglTtdText, font: 'Arial', size: 20 })],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: 'Penanggung Jawab', font: 'Arial', size: 20, bold: true })],
              }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun({ text: '', size: 20 })] }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 60, after: 20 },
                children: [
                  new TextRun({
                    text: pjName,
                    font: 'Arial',
                    size: 20,
                    bold: true,
                    underline: { type: UnderlineType.SINGLE },
                  }),
                ],
              }),
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: pjNip, font: 'Arial', size: 18 })],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const document = new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              width: 11906, // A4 width (210mm)
              height: 16838, // A4 height (297mm)
            },
            margin: {
              top: 794, // ~14mm
              right: 850, // ~15mm
              bottom: 680, // ~12mm
              left: 850, // ~15mm
            },
          },
        },
        children: [
          kopTable,
          metaTable,
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 30 },
            children: [
              new TextRun({
                text: 'SURAT PERMINTAAN BARANG',
                font: 'Arial',
                size: 24, // 12pt
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 260 },
            children: [
              new TextRun({
                text: 'ATK/CETAKAN/DLL',
                font: 'Arial',
                size: 24,
                bold: true,
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 0, after: 140 },
            children: [
              new TextRun({
                text: `Tim : ${trx.nama_tim || '-'}`,
                font: 'Arial',
                size: 21, // 10.5pt
              }),
            ],
          }),
          itemsTable,
          new Paragraph({
            spacing: { before: 180, after: 260 },
            children: [
              new TextRun({
                text: `Catatan: ${trx.keterangan || '-'}`,
                font: 'Arial',
                size: 19,
                italics: true,
                color: '374151',
              }),
            ],
          }),
          signatureTable,
        ],
      },
    ],
  });

  const blob = await Packer.toBlob(document);
  triggerBlobDownload(blob, buildSpbFilename(trx, 'docx'));
}
