// "Share your score": the card as a picture, and the link that goes with it.
// The card is the app's own share card (PointB/Today/ShareParts.swift, ShareCardFrame): a paper card whatever the
// light, the logo, the round in the corner, then the score. It never names a place, so it never spoils the round.

import { SETTINGS, WORDS } from './config.js';
import { number, dateWords, shareQuery } from './rules.js';

// Palette.swift's day colours: the card is printed, so it does not follow the light.
const INK = '#172421', CARD = '#FBF7F0', SAND = '#E7DCC7', BORDER = '#D8CBB3', MUTED = '#6A655B', SOFT = '#4C5250', TEAL = '#1D6B73';
const BLOCK = ['#D9652B', '#F6BF36', '#6E7F2F'];   // tangerine, mustard, olive (bands 0, 1, 2)
// The card is 360 points wide, drawn at three pixels a point, and 16 wide to 10 high: the app's own least height for a
// card (GameConfig.shareCardWidestRatio). Messages shows a picture whole only between 16:9 and 3:4 and trims anything
// wider at both sides, which is how the card as it was first drawn (360 by 153) arrived with its logo and date cut.
// As in the app, the parts keep their sizes and stand evenly further apart.
export const CARD_SIZE = { width: 360, height: 225, scale: 3 };
const SCALE = CARD_SIZE.scale, WIDTH = CARD_SIZE.width, HEIGHT = CARD_SIZE.height;

let logo = null;
function loadLogo() {
  if (!logo) logo = new Promise((done, fail) => {
    const picture = new Image();
    picture.onload = () => done(picture);
    picture.onerror = () => fail(new Error('logo'));
    picture.src = new URL('../assets/point-b-horizontal.png', import.meta.url).href;
  });
  return logo;
}

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Draws the card for a finished round onto a canvas (1080 × 675).
export async function drawCard(canvas, { date, roundNumber, total, bands }) {
  await Promise.all([loadLogo(), document.fonts ? Promise.all([document.fonts.load('600 18px Jost'), document.fonts.load('400 13px Jost')]) : null]).catch(() => {});
  const picture = await loadLogo().catch(() => null);
  canvas.width = WIDTH * SCALE; canvas.height = HEIGHT * SCALE;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  const radius = 22, edge = 1.5;
  rounded(ctx, 0, 0, WIDTH, HEIGHT, radius);
  ctx.save(); ctx.clip();
  ctx.fillStyle = CARD; ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = SAND; ctx.beginPath(); ctx.arc(WIDTH + 40 - 55, -40 + 55, 55, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  rounded(ctx, edge / 2, edge / 2, WIDTH - edge, HEIGHT - edge, radius - edge / 2);
  ctx.strokeStyle = BORDER; ctx.lineWidth = edge; ctx.stroke();

  // ShareCardFrame's own measures: 22 above the logo, 20 under the last line, 6 under the logo's row, and what is
  // left shared evenly above the score and above the line.
  const margin = 20, top = 22, bottom = 20, header = 32, clearance = 6;
  const scoreTall = 26, lineTall = 19;             // the 18-point score's line and the 13-point line, as the app sets them
  const gap = (HEIGHT - top - header - clearance - scoreTall - lineTall - bottom) / 2;
  if (picture) ctx.drawImage(picture, margin, top, header * picture.naturalWidth / picture.naturalHeight, header);
  ctx.textBaseline = 'middle';
  ctx.font = '400 13px Jost, sans-serif'; ctx.fillStyle = MUTED; ctx.textAlign = 'right';
  const corner = (roundNumber ? `No. ${roundNumber} · ` : '') + dateWords(date, true);
  ctx.fillText(corner, WIDTH - margin, top + header / 2);

  // The score, then the five places as colours.
  const row = top + header + clearance + gap + scoreTall / 2;
  ctx.textAlign = 'left'; ctx.font = '700 18px Jost, sans-serif'; ctx.fillStyle = TEAL;
  const words = number(total);
  ctx.fillText(words, margin, row + 0.5);
  let x = margin + ctx.measureText(words).width + 12;
  for (const b of bands) { rounded(ctx, x, row - 9, 18, 18, 4); ctx.fillStyle = BLOCK[b] || BLOCK[0]; ctx.fill(); x += 22; }

  ctx.font = '400 13px Jost, sans-serif'; ctx.fillStyle = SOFT;
  ctx.fillText(WORDS.cardLine, margin, row + scoreTall / 2 + gap + lineTall / 2);
  return canvas;
}

export function shareLink(score) { return SETTINGS.page + '?' + shareQuery(score); }

function cardFile(canvas, date) {
  return new Promise((done) => canvas.toBlob((blob) => done(blob ? new File([blob], `point-b-${date}.png`, { type: 'image/png' }) : null), 'image/png'));
}

// How this browser can send it: 'sheet' (the share sheet, with the picture), 'link' (the share sheet, link only)
// or 'copy' (nothing to hand it to, so the link is copied).
export function shareWay() {
  if (navigator.share && navigator.canShare) {
    try { if (navigator.canShare({ files: [new File([new Blob(['x'], { type: 'image/png' })], 'x.png', { type: 'image/png' })] })) return 'sheet'; } catch { /* no files */ }
  }
  return navigator.share ? 'link' : 'copy';
}

// Sends it. Resolves 'sent', 'copied', 'cancelled' or 'failed'.
export async function send(canvas, score) {
  const link = shareLink(score), way = shareWay(), withLink = SETTINGS.share === 'card-and-link';
  try {
    if (way === 'sheet') {
      const file = await cardFile(canvas, score.date);
      if (file) { await navigator.share(withLink ? { files: [file], text: link } : { files: [file] }); return 'sent'; }
    }
    if (way !== 'copy') { await navigator.share({ url: link }); return 'sent'; }
    await navigator.clipboard.writeText(link);
    return 'copied';
  } catch (error) {
    if (error && error.name === 'AbortError') return 'cancelled';
    try { await navigator.clipboard.writeText(link); return 'copied'; } catch { return 'failed'; }
  }
}
