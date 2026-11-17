const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const QRCode = require('qrcode');
const { ConflictError } = require('../errors');

/** One A5 landscape bib per page, with the existing secure check-in QR payload. */
async function generateBibPdf(registrations, { eventDate, qrPrefix = 'nvcyclothon-checkin:' } = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('NV Cyclothon - Race Bibs');
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const allowed = new Set(regular.getCharacterSet());
  const safe = (value) => [...String(value || '')].map((c) => allowed.has(c.codePointAt(0)) ? c : '?').join('');
  const colors = { '10 Km Green Ride': rgb(0.12, 0.44, 0.29), '30 Km MTB Challenge': rgb(0.08, 0.34, 0.65),
    '60 Km Road Challenge': rgb(0.8, 0.22, 0.12), 'Kid-o-thon': rgb(0.48, 0.22, 0.65) };
  for (const rider of registrations) {
    if (!rider.bib_number || !rider.checkin_token) throw new ConflictError('Generate bib numbers before downloading the PDF');
    const page = pdf.addPage([595.28, 419.53]);
    const { width, height } = page.getSize();
    page.drawRectangle({ x: 0, y: 0, width, height, color: rgb(1, 1, 1) });
    const accent = colors[rider.ride_category] || rgb(0.1, 0.2, 0.3);
    page.drawRectangle({ x: 12, y: 12, width: width - 24, height: height - 24, borderColor: accent, borderWidth: 2 });
    page.drawRectangle({ x: 12, y: height - 75, width: width - 24, height: 63, color: accent });
    page.drawText('NV CYCLOTHON 2026', { x: 32, y: height - 43, size: 22, font: bold, color: rgb(1, 1, 1) });
    page.drawText(safe(rider.ride_category).toUpperCase(), { x: 32, y: height - 63, size: 12, font: regular, color: rgb(1, 1, 1) });
    const bibSize = 150;
    const bibWidth = bold.widthOfTextAtSize(rider.bib_number, bibSize);
    page.drawText(rider.bib_number, { x: (width - bibWidth) / 2, y: 158, size: bibSize, font: bold, color: rgb(0.04, 0.08, 0.1) });
    const name = safe(rider.full_name);
    let nameSize = 20;
    while (bold.widthOfTextAtSize(name, nameSize) > 405 && nameSize > 9) nameSize--;
    let fitted = name;
    while (bold.widthOfTextAtSize(fitted, nameSize) > 405) fitted = fitted.slice(0, -1);
    page.drawText(fitted, { x: 32, y: 108, size: nameSize, font: bold });
    page.drawText(`REGISTRATION #${rider.id}`, { x: 32, y: 80, size: 10, font: regular });
    if (rider.batch_name) page.drawText(safe(rider.batch_name).slice(0, 50), { x: 32, y: 60, size: 11, font: regular });
    page.drawText(safe(eventDate || ''), { x: 32, y: 33, size: 10, font: regular });
    const qr = await pdf.embedPng(await QRCode.toBuffer(`${qrPrefix}${rider.checkin_token}`, { width: 240, margin: 2, errorCorrectionLevel: 'M' }));
    page.drawImage(qr, { x: width - 126, y: 27, width: 94, height: 94 });
    page.drawText('ENTRY QR', { x: width - 103, y: 20, size: 8, font: regular });
  }
  return Buffer.from(await pdf.save());
}
module.exports = { generateBibPdf };
