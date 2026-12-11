// رسومات توضيحية أصلية (SVG) لنسخة العرض التجريبية — من إنتاج المشروع نفسه، بلا أصول خارجية.
// كل صورة منتجة هنا تُعرض في المتجر مع وسم «صورة توضيحية».

export const W = 1000, H = 1250;

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (c) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return '#' + [f(r), f(g), f(b)].map((c) => c.toString(16).padStart(2, '0')).join('');
}
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };

const defs = (bg) => `
<defs>
  <linearGradient id="lit" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#fff" stop-opacity=".16"/>
    <stop offset=".45" stop-color="#fff" stop-opacity="0"/>
    <stop offset="1" stop-color="#000" stop-opacity=".22"/>
  </linearGradient>
  <linearGradient id="litV" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff" stop-opacity=".10"/>
    <stop offset="1" stop-color="#000" stop-opacity=".18"/>
  </linearGradient>
  <radialGradient id="floor" cx=".5" cy=".5" r=".5">
    <stop offset="0" stop-color="#000" stop-opacity=".28"/>
    <stop offset="1" stop-color="#000" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="bgGlow" cx=".5" cy=".38" r=".75">
    <stop offset="0" stop-color="${bg ? shade(bg, 0.18) : '#fff'}"/>
    <stop offset="1" stop-color="${bg || '#fff'}"/>
  </radialGradient>
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="7" result="n"/>
    <feColorMatrix type="saturate" values="0"/>
    <feComponentTransfer><feFuncA type="table" tableValues="0 .07"/></feComponentTransfer>
    <feComposite in2="SourceGraphic" operator="in"/>
  </filter>
  <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter>
</defs>`;

const svg = (body, { w = W, h = H, bg = null } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs(bg)}${bg ? `<rect width="${w}" height="${h}" fill="url(#bgGlow)"/>` : ''}${body}</svg>`;

// يرسم المسار بلون أساسي + تظليل جانبي + حبيبات خامة
const fab = (d, c, extra = '') =>
  `<path d="${d}" fill="${c}" ${extra}/><path d="${d}" fill="url(#lit)"/><path d="${d}" fill="${c}" filter="url(#grain)" opacity=".9"/>`;
const line = (d, c, w = 3, op = 0.45, dash = '') =>
  `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-opacity="${op}" stroke-linecap="round" stroke-linejoin="round" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
const mirror = (d) => d.replace(/(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (m, x, y) => `${1000 - +x} ${y}`);

/* ───────────── العارض (المانيكان) ───────────── */
const SKIN = '#d8c9b5';
const armL = 'M356 298 C322 318 312 360 306 420 L296 565 L290 722 L338 724 L346 568 L362 432 Z';
const head = () => `
  <ellipse cx="500" cy="158" rx="60" ry="76" fill="${SKIN}"/><ellipse cx="500" cy="158" rx="60" ry="76" fill="url(#lit)"/>
  <path d="M472 222 L470 290 L530 290 L528 222 Z" fill="${shade(SKIN, -0.08)}"/>`;
const arms = () => `
  ${fab(armL, SKIN)}${fab(mirror(armL), SKIN)}
  <ellipse cx="314" cy="748" rx="24" ry="34" fill="${SKIN}"/><ellipse cx="686" cy="748" rx="24" ry="34" fill="${shade(SKIN, -0.1)}"/>`;
const torso = () => fab('M372 296 Q500 276 628 296 L616 640 L384 640 Z', SKIN);
const trousers = (c = '#2b2a28') => `
  ${fab('M386 615 L614 615 L632 1128 L522 1128 L504 770 L496 770 L478 1128 L368 1128 Z', c)}
  ${line('M500 625 L500 770', shade(c, -0.4), 3, 0.5)}
  ${line('M430 640 L425 1120', '#fff', 2, 0.06)}${line('M570 640 L575 1120', '#000', 2, 0.15)}`;
const feet = (c = '#191918') => `
  <path d="M364 1124 L482 1124 Q490 1160 470 1170 L352 1170 Q338 1150 364 1124Z" fill="${c}"/>
  <path d="M518 1124 L636 1124 Q662 1150 648 1170 L530 1170 Q510 1160 518 1124Z" fill="${shade(c, -0.1)}"/>`;
const stand = () => `<ellipse cx="500" cy="1185" rx="230" ry="26" fill="url(#floor)"/>`;

export function mannequin({ top = '', trouserColor = '#2b2a28', shoeColor = '#191918', overArms = false, extra = '' } = {}) {
  return `${stand()}${trousers(trouserColor)}${feet(shoeColor)}${head()}${overArms ? '' : arms()}${torso()}${overArms ? arms() : ''}${top}${extra}`;
}

/* ───────────── الملابس ───────────── */
const sleeveLongL = 'M374 298 L342 316 Q312 372 306 470 L292 712 L344 716 L358 486 L380 420 Z';
const sleeveShortL = 'M374 298 Q332 312 304 400 L296 432 L350 452 L372 402 Z';

export const garments = {
  tshirt(c) {
    const d = shade(c, -0.35);
    return `${fab(sleeveShortL, c)}${fab(mirror(sleeveShortL), shade(c, -0.05))}
      ${fab('M372 296 Q430 280 468 280 Q500 304 532 280 Q570 280 628 296 L622 650 L378 650 Z', c)}
      ${line('M468 282 Q500 318 532 282', d, 7, 0.55)}
      ${line('M300 425 L352 444', d, 2, 0.35)}${line('M700 425 L648 444', d, 2, 0.35)}
      ${line('M400 340 Q420 470 410 640', d, 2, 0.15)}${line('M600 340 Q585 470 594 640', d, 2, 0.2)}
      ${line('M380 642 L620 642', d, 2, 0.3)}`;
  },
  shirt(c) {
    const d = shade(c, -0.4);
    return `${fab(sleeveLongL, c)}${fab(mirror(sleeveLongL), shade(c, -0.05))}
      ${fab('M372 296 Q430 280 468 278 L500 330 L532 278 Q570 280 628 296 L624 668 Q500 690 376 668 Z', c)}
      ${fab('M468 276 L436 312 L494 342 L500 330 Z', shade(c, 0.05))}${fab('M532 276 L564 312 L506 342 L500 330 Z', shade(c, -0.03))}
      ${line('M500 334 L500 676', d, 2.5, 0.45)}
      ${[380, 440, 500, 560, 620].map((y) => `<circle cx="500" cy="${y}" r="6" fill="${shade(c, 0.4)}" stroke="${d}" stroke-opacity=".4"/>`).join('')}
      ${line('M548 390 L598 390 L598 446 Q573 456 548 446 Z', d, 2.5, 0.4)}
      ${line('M292 690 L344 694', d, 3, 0.4)}${line('M708 690 L656 694', d, 3, 0.4)}
      ${line('M410 360 Q430 500 414 660', d, 2, 0.15)}`;
  },
  sweater(c) {
    const d = shade(c, -0.35);
    const ribs = (x1, x2, y1, y2, n) => Array.from({ length: n }, (_, i) => { const x = x1 + ((x2 - x1) * (i + 0.5)) / n; return line(`M${x} ${y1} L${x} ${y2}`, d, 2, 0.35); }).join('');
    const cable = [430, 500, 570].map((x) => Array.from({ length: 9 }, (_, i) => line(`M${x - 12} ${330 + i * 34} Q${x} ${346 + i * 34} ${x + 12} ${330 + i * 34}`, d, 3, 0.3)).join('')).join('');
    return `${fab(sleeveLongL, c)}${fab(mirror(sleeveLongL), shade(c, -0.05))}
      ${fab('M372 296 Q430 280 466 280 Q500 300 534 280 Q570 280 628 296 L622 650 L378 650 Z', c)}
      ${fab('M380 612 L620 612 L622 660 L378 660 Z', shade(c, -0.08))}${ribs(380, 620, 616, 656, 24)}
      ${fab('M290 684 L344 688 L343 722 L289 720 Z', shade(c, -0.08))}${fab(mirror('M290 684 L344 688 L343 722 L289 720 Z'), shade(c, -0.12))}
      ${line('M466 282 Q500 316 534 282', d, 10, 0.5)}${cable}`;
  },
  overshirt(c) {
    const d = shade(c, -0.42);
    const pocket = (x) => `${fab(`M${x} 380 L${x + 76} 380 L${x + 76} 468 Q${x + 38} 480 ${x} 468 Z`, shade(c, -0.04))}${fab(`M${x - 4} 372 L${x + 80} 372 L${x + 80} 404 L${x + 38} 414 L${x - 4} 404 Z`, shade(c, 0.04))}${line(`M${x + 4} 384 L${x + 72} 384`, d, 1.5, 0.5, '5 5')}<circle cx="${x + 38}" cy="402" r="6" fill="${shade(c, -0.5)}"/>`;
    return `${fab(sleeveLongL, c)}${fab(mirror(sleeveLongL), shade(c, -0.06))}
      ${fab('M366 294 Q430 276 466 274 L500 336 L534 274 Q570 276 634 294 L628 690 Q500 708 372 690 Z', c)}
      ${fab('M466 270 L424 318 L494 350 L500 336 Z', shade(c, 0.06))}${fab('M534 270 L576 318 L506 350 L500 336 Z', shade(c, -0.02))}
      ${line('M502 340 L502 698', d, 3, 0.55)}${line('M510 340 L510 698', d, 1.5, 0.35, '6 6')}
      ${[400, 480, 560, 640].map((y) => `<circle cx="506" cy="${y}" r="8" fill="${shade(c, -0.55)}"/>`).join('')}
      ${pocket(404)}${pocket(520)}
      ${line('M372 680 Q500 700 628 680', d, 2, 0.4, '6 6')}
      ${line('M290 676 L344 682', d, 3, 0.45)}${line('M710 676 L656 682', d, 3, 0.45)}`;
  },
  coat(c) {
    const d = shade(c, -0.42);
    const sl = 'M372 300 L338 318 Q306 372 300 470 L286 742 L346 746 L360 486 L382 420 Z';
    return `${fab(sl, c)}${fab(mirror(sl), shade(c, -0.06))}
      ${fab('M362 296 Q430 276 466 272 L500 360 L534 272 Q570 276 638 296 L652 980 Q500 1000 348 980 Z', c)}
      ${fab('M466 270 L410 330 L446 372 L420 410 L500 560 L500 360 Z', shade(c, 0.07))}
      ${fab('M534 270 L590 330 L554 372 L580 410 L500 560 L500 360 Z', shade(c, -0.04))}
      ${line('M500 560 L500 990', d, 3, 0.45)}
      ${[620, 720, 820].map((y) => `<circle cx="452" cy="${y}" r="9" fill="${shade(c, -0.55)}"/><circle cx="548" cy="${y}" r="9" fill="${shade(c, -0.55)}"/>`).join('')}
      ${line('M392 780 L446 772', d, 3, 0.45)}${line('M608 780 L554 772', d, 3, 0.45)}
      ${line('M420 600 Q438 800 420 980', d, 2, 0.15)}${line('M590 600 Q570 800 584 980', d, 2, 0.2)}
      ${line('M286 726 L346 730', d, 3, 0.4)}${line('M714 726 L654 730', d, 3, 0.4)}`;
  },
  bomber(c) {
    const d = shade(c, -0.45), rib = shade(c, -0.2);
    const sl = 'M370 300 L336 320 Q304 380 298 470 L288 684 L350 688 L362 486 L382 420 Z';
    return `${fab(sl, c)}${fab(mirror(sl), shade(c, -0.06))}
      ${fab('M286 680 L352 684 L350 724 L284 720 Z', rib)}${fab(mirror('M286 680 L352 684 L350 724 L284 720 Z'), shade(rib, -0.06))}
      ${fab('M366 296 Q430 278 470 276 Q500 290 530 276 Q570 278 634 296 Q648 470 640 600 L360 600 Q352 470 366 296 Z', c)}
      ${fab('M360 596 L640 596 L636 660 L364 660 Z', rib)}
      ${Array.from({ length: 28 }, (_, i) => line(`M${370 + i * 10} 600 L${370 + i * 10} 656`, d, 1.5, 0.3)).join('')}
      ${fab('M462 262 Q500 286 538 262 L548 290 Q500 314 452 290 Z', rib)}
      ${line('M500 296 L500 656', '#b9b3a8', 4, 0.9)}${line('M500 296 L500 656', '#000', 1, 0.4, '3 3')}
      ${line('M410 420 L452 520', d, 3, 0.45)}${line('M590 420 L548 520', d, 3, 0.45)}
      ${fab('M314 380 L346 376 L344 420 L312 424 Z', shade(c, -0.1))}`;
  },
  trucker(c) {
    // جاكيت سويدي (مستخدم في عدّة العرض الحيّ)
    const d = shade(c, -0.45);
    const sl = 'M370 300 L338 318 Q306 380 300 470 L290 690 L346 694 L360 486 L382 420 Z';
    return `${fab(sl, c)}${fab(mirror(sl), shade(c, -0.06))}
      ${fab('M366 294 Q430 276 466 274 L500 336 L534 274 Q570 276 634 294 L630 640 L370 640 Z', c)}
      ${fab('M370 600 L630 600 L630 650 L370 650 Z', shade(c, -0.07))}
      ${fab('M466 270 L428 322 L494 352 L500 336 Z', shade(c, 0.08))}${fab('M534 270 L572 322 L506 352 L500 336 Z', shade(c, -0.02))}
      ${line('M372 400 L628 400', d, 2, 0.45, '6 5')}${line('M380 404 L460 470 M620 404 L540 470', d, 2, 0.45, '6 5')}
      ${line('M500 340 L500 648', d, 3, 0.55)}
      ${[420, 500, 560, 624].map((y) => `<circle cx="512" cy="${y}" r="8" fill="#b08a52"/>`).join('')}
      ${fab('M410 420 L470 420 L470 470 L410 470 Z', shade(c, 0.04))}${fab('M530 420 L590 420 L590 470 L530 470 Z', shade(c, -0.02))}
      ${line('M290 674 L346 678', d, 3, 0.45)}${line('M710 674 L654 678', d, 3, 0.45)}`;
  },
};

const hanger = () => `
  ${line('M500 262 L500 236 Q500 214 520 210 Q542 206 542 186 Q542 164 520 164 Q500 164 498 182', '#8a8378', 8, 1)}
  ${line('M388 300 L500 258 L612 300', '#a39886', 12, 1)}`;

export function clothingImage(type, color, view, bg) {
  const g = garments[type](color);
  const long = type === 'coat';
  if (view === 'alone') return svg(`<g transform="translate(0 ${long ? -10 : 70})">${hanger()}${g}</g><ellipse cx="500" cy="1170" rx="260" ry="18" fill="url(#floor)" opacity=".5"/>`, { bg });
  return svg(mannequin({ top: g, trouserColor: color === '#2b2a28' || lum(color) < 0.2 ? '#cbb89f' : '#2b2a28' }), { bg });
}

/* ───────────── الأحذية ───────────── */
function shoeShape(kind, c, accent, sole) {
  const d = shade(c, -0.42);
  const soleD = kind === 'runner'
    ? 'M120 590 L860 590 Q920 588 914 540 L906 500 Q760 520 640 506 Q520 492 400 512 Q260 532 140 500 Q96 520 104 556 Q110 590 120 590 Z'
    : kind === 'loafer'
      ? 'M140 580 L860 580 Q900 580 896 548 L890 530 L150 530 Q120 534 124 556 Q128 580 140 580 Z'
      : kind === 'boot'
        ? 'M130 590 L860 590 Q906 588 900 552 L894 526 L140 526 Q108 530 112 560 Q116 590 130 590 Z'
        : 'M126 574 L862 574 Q904 574 902 540 L898 512 L134 512 Q104 516 108 546 Q112 574 126 574 Z';
  let upper = '', details = '';
  if (kind === 'sneaker' || kind === 'runner' || kind === 'high') {
    const hi = kind === 'high';
    upper = hi
      ? 'M140 514 L134 250 Q136 200 176 192 L280 188 Q318 220 336 246 L352 214 Q384 200 412 222 L440 268 Q520 300 600 348 Q700 398 800 416 Q882 432 898 482 L896 514 Z'
      : 'M140 514 L136 404 Q138 352 178 334 L250 320 Q300 318 334 300 L352 244 Q384 230 412 250 L440 274 Q520 304 600 350 Q700 400 800 418 Q882 434 898 482 L896 514 Z';
    const collar = hi ? 'M178 196 Q250 186 330 244 L322 262 Q250 210 184 214 Z' : 'M182 338 Q250 304 336 302 L330 318 Q250 322 188 350 Z';
    const heel = hi ? 'M140 514 L134 250 Q136 200 176 192 L214 192 Q196 360 236 514 Z' : 'M140 514 L136 404 Q138 352 178 334 L214 328 Q200 430 236 514 Z';
    const laces = Array.from({ length: 5 }, (_, i) => { const x = 420 + i * 34, y = 268 + i * 17; return line(`M${x} ${y} L${x + 26} ${y - 26}`, lum(c) > 0.7 ? shade(c, -0.25) : shade(c, 0.6), 7, 0.95); }).join('');
    details = `
      ${fab(hi ? 'M336 246 L352 214 Q384 200 412 222 L446 290 L370 300 Z' : 'M334 300 L352 244 Q384 230 412 250 L446 296 L370 312 Z', shade(c, 0.08))}
      ${fab(collar, shade(c, -0.55))}
      ${fab(heel, accent)}
      ${fab('M760 416 Q872 430 898 482 L896 514 L742 514 Q722 460 760 416 Z', shade(c, -0.05))}
      ${fab('M292 506 Q410 384 612 364 Q526 424 484 506 Z', accent)}
      ${laces}
      ${line(upper, shade(c, -0.35), 3, 0.7)}
      ${line('M150 500 L884 500', shade(c, -0.35), 2, 0.5, '7 6')}
      ${kind === 'runner' ? Array.from({ length: 30 }, (_, i) => `<circle cx="${590 + (i % 10) * 22}" cy="${400 + Math.floor(i / 10) * 22}" r="4" fill="${shade(c, -0.4)}" opacity=".3"/>`).join('') : ''}`;
  } else if (kind === 'loafer') {
    upper = 'M154 530 Q140 450 200 420 Q300 380 420 384 Q520 386 600 410 Q760 440 860 470 Q896 492 890 530 Z';
    details = `
      ${line('M520 404 Q560 470 700 470 Q800 466 862 474', d, 3, 0.5, '6 5')}
      ${fab('M470 418 Q540 400 620 420 L620 450 Q540 436 470 452 Z', shade(c, -0.12))}
      <ellipse cx="545" cy="436" rx="22" ry="8" fill="${shade(c, -0.55)}"/>
      ${line('M200 420 Q300 392 430 392', d, 6, 0.55)}`;
  } else if (kind === 'boot') {
    upper = 'M140 526 Q128 340 150 140 L380 120 Q400 300 430 340 Q560 380 760 410 Q880 432 894 526 Z';
    details = `
      ${fab('M210 520 Q200 360 230 240 L340 236 Q330 380 360 520 Z', shade(c, -0.18))}
      ${Array.from({ length: 9 }, (_, i) => line(`M${232 + i * 13} 250 L${220 + i * 15} 510`, shade(c, -0.4), 2, 0.35)).join('')}
      ${fab('M150 140 L120 70 L180 74 L190 138 Z', shade(c, -0.1))}
      ${line('M150 140 L380 120', d, 8, 0.5)}${line('M150 516 L884 516', d, 2, 0.4, '7 6')}`;
  }
  return `<g>${fab(soleD, sole)}${line(soleD, '#000', 2, 0.15)}${fab(upper, c)}${details}</g>`;
}

export function shoeImage(kind, c, accent, sole, view, bg) {
  const shoe = shoeShape(kind, c, accent, sole);
  if (view === 'alone') return svg(`<ellipse cx="500" cy="${kind === 'boot' ? 860 : 860}" rx="360" ry="34" fill="url(#floor)"/><g transform="translate(0 280)">${shoe}</g>`, { bg });
  // على القدم: ساق وطرف بنطال فوق فتحة الحذاء
  const legX = kind === 'boot' ? 250 : 250;
  const leg = `
    ${fab(`M${legX - 70} 0 L${legX + 150} 0 L${legX + 140} ${kind === 'boot' ? 160 : 330} L${legX - 80} ${kind === 'boot' ? 170 : 330} Z`, SKIN)}
    ${fab(`M${legX - 110} -400 L${legX + 190} -400 L${legX + 200} ${kind === 'boot' ? 150 : 210} L${legX - 120} ${kind === 'boot' ? 160 : 220} Z`, '#3a3936')}
    ${line(`M${legX - 116} ${kind === 'boot' ? 150 : 214} L${legX + 196} ${kind === 'boot' ? 146 : 206}`, '#000', 3, 0.3)}`;
  return svg(`<ellipse cx="500" cy="900" rx="380" ry="36" fill="url(#floor)"/><g transform="translate(0 320)">${leg}${shoe}</g>`, { bg });
}

/* ───────────── الإكسسوارات ───────────── */
function cardholder(c, x = 150, y = 400, w = 700, h = 450) {
  const d = shade(c, -0.4);
  const slot = (yy) => `${fab(`M${x} ${yy} Q${x + w / 2} ${yy + 34} ${x + w} ${yy} L${x + w} ${y + h - 30} Q${x + w} ${y + h} ${x + w - 30} ${y + h} L${x + 30} ${y + h} Q${x} ${y + h} ${x} ${y + h - 30} Z`, shade(c, (yy - y) / h * -0.08))}${line(`M${x} ${yy} Q${x + w / 2} ${yy + 34} ${x + w} ${yy}`, d, 3, 0.5)}`;
  return `<rect x="${x + 10}" y="${y + h - 6}" width="${w - 20}" height="40" rx="20" fill="url(#floor)" filter="url(#soft)"/>
    ${fab(`M${x + 34} ${y} L${x + w - 34} ${y} Q${x + w} ${y} ${x + w} ${y + 34} L${x + w} ${y + h - 34} Q${x + w} ${y + h} ${x + w - 34} ${y + h} L${x + 34} ${y + h} Q${x} ${y + h} ${x} ${y + h - 34} L${x} ${y + 34} Q${x} ${y} ${x + 34} ${y} Z`, c)}
    ${slot(y + 80)}${slot(y + 160)}
    <rect x="${x + 14}" y="${y + 14}" width="${w - 28}" height="${h - 28}" rx="24" fill="none" stroke="${shade(c, 0.3)}" stroke-opacity=".55" stroke-width="2.5" stroke-dasharray="9 7"/>
    <g transform="translate(${x + w / 2 - 34} ${y + h - 108}) scale(.09)" fill="${d}" opacity=".55"><path d="M8 327 190 237 190 167 335 72 550 274 550 244 765 144 765 184 570 282 570 365 465 432 210 194 210 274 8 372Z"/></g>`;
}
function bag(c) {
  const d = shade(c, -0.45);
  return `${line('M300 560 Q300 180 500 170 Q700 180 700 560', shade(c, -0.15), 22, 1)}${line('M300 560 Q300 180 500 170 Q700 180 700 560', '#000', 22, 0.15)}
    <ellipse cx="500" cy="1000" rx="330" ry="30" fill="url(#floor)"/>
    ${fab('M230 540 Q230 520 252 520 L748 520 Q770 520 770 540 L790 950 Q790 980 760 980 L240 980 Q210 980 210 950 Z', c)}
    ${fab('M236 520 L764 520 Q770 690 700 720 L300 720 Q230 690 236 520 Z', shade(c, 0.04))}
    ${line('M250 530 L750 530', '#fff', 2, 0.2)}${line('M250 540 Q240 690 300 708 L700 708 Q760 690 750 540', shade(c, 0.35), 2.5, 0.6, '9 7')}
    <rect x="470" y="690" width="60" height="64" rx="10" fill="#b8a27c"/><rect x="484" y="704" width="32" height="36" rx="6" fill="${d}"/>
    <rect x="276" y="520" width="20" height="40" fill="#b8a27c"/><rect x="704" y="520" width="20" height="40" fill="#b8a27c"/>`;
}
function watch(strap, dial = '#f4efe7') {
  const d = shade(strap, -0.4);
  return `<ellipse cx="500" cy="1080" rx="200" ry="24" fill="url(#floor)"/>
    ${fab('M430 120 L570 120 L560 470 L440 470 Z', strap)}${fab('M440 780 L560 780 L570 1060 L430 1060 Z', shade(strap, -0.06))}
    ${Array.from({ length: 5 }, (_, i) => `<ellipse cx="500" cy="${860 + i * 40}" rx="7" ry="9" fill="${d}"/>`).join('')}
    ${line('M440 130 L440 460 M560 130 L560 460 M444 790 L444 1050 M556 790 L556 1050', shade(strap, 0.35), 2, 0.5, '7 6')}
    <circle cx="500" cy="625" r="190" fill="#c9c3b8"/><circle cx="500" cy="625" r="190" fill="url(#lit)"/>
    <circle cx="500" cy="625" r="164" fill="${dial}"/>
    ${Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; return `<line x1="${500 + Math.sin(a) * 140}" y1="${625 - Math.cos(a) * 140}" x2="${500 + Math.sin(a) * (i % 3 ? 126 : 112)}" y2="${625 - Math.cos(a) * (i % 3 ? 126 : 112)}" stroke="#191918" stroke-width="${i % 3 ? 4 : 8}"/>`; }).join('')}
    <line x1="500" y1="625" x2="560" y2="560" stroke="#191918" stroke-width="10" stroke-linecap="round"/>
    <line x1="500" y1="625" x2="440" y2="520" stroke="#191918" stroke-width="6" stroke-linecap="round"/>
    <line x1="500" y1="625" x2="500" y2="750" stroke="#69323E" stroke-width="3"/>
    <circle cx="500" cy="625" r="12" fill="#191918"/><rect x="688" y="600" width="26" height="50" rx="8" fill="#b4ada2"/>`;
}
function belt(c, buckle = '#b8a27c') {
  const d = shade(c, -0.4);
  return `<g transform="rotate(-24 500 625)">
    <rect x="80" y="760" width="840" height="30" rx="15" fill="url(#floor)" filter="url(#soft)"/>
    ${fab('M150 580 L920 580 Q940 625 920 670 L150 670 Z', c)}
    ${line('M160 594 L912 594 M160 656 L912 656', shade(c, 0.35), 2.5, 0.55, '8 6')}
    ${Array.from({ length: 5 }, (_, i) => `<ellipse cx="${640 + i * 48}" cy="625" rx="7" ry="10" fill="${d}"/>`).join('')}
    ${fab('M200 570 L250 570 L250 680 L200 680 Z', shade(c, -0.12))}
    <rect x="70" y="545" width="120" height="160" rx="18" fill="none" stroke="${buckle}" stroke-width="22"/>
    <rect x="70" y="545" width="120" height="160" rx="18" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="6"/>
    <line x1="130" y1="560" x2="130" y2="690" stroke="${shade(buckle, -0.2)}" stroke-width="12" stroke-linecap="round"/></g>`;
}

export function accessoryImage(kind, c, view, bg) {
  if (kind === 'cardholder') {
    if (view === 'alone') return svg(cardholder(c), { bg });
    // «مع البطاقات»: لقطة قريبة تُظهر الخامة والبطاقات داخل الجيوب
    return svg(`<g transform="rotate(-8 500 640)">${cardholder(c, 120, 420, 760, 480)}
      <rect x="230" y="360" width="400" height="250" rx="18" fill="#F4EFE7" transform="rotate(6 430 480)"/><rect x="250" y="398" width="120" height="16" rx="8" fill="#CAB39A" transform="rotate(6 430 480)"/>
      ${fab('M120 500 Q500 534 880 500 L880 870 Q880 900 850 900 L150 900 Q120 900 120 870 Z', shade(c, -0.05))}${line('M120 500 Q500 534 880 500', shade(c, -0.4), 3, 0.5)}</g>`, { bg });
  }
  if (kind === 'bag') {
    if (view === 'alone') return svg(bag(c), { bg });
    const strap = line('M392 300 Q470 420 620 640 L690 760', shade(c, -0.15), 20, 1);
    const b = `<g transform="translate(470 560) scale(.42)">${fab('M230 540 Q230 520 252 520 L748 520 Q770 520 770 540 L790 950 Q790 980 760 980 L240 980 Q210 980 210 950 Z', c)}${fab('M236 520 L764 520 Q770 690 700 720 L300 720 Q230 690 236 520 Z', shade(c, 0.04))}<rect x="470" y="690" width="60" height="64" rx="10" fill="#b8a27c"/></g>`;
    return svg(mannequin({ top: garments.tshirt('#F4EFE7'), extra: strap + b }), { bg });
  }
  if (kind === 'watch') {
    if (view === 'alone') return svg(watch(c), { bg });
    // على المعصم
    return svg(`<ellipse cx="500" cy="980" rx="420" ry="40" fill="url(#floor)"/>
      ${fab('M-20 560 L760 520 Q860 516 900 560 Q940 640 880 700 Q840 730 760 720 L-20 760 Z', SKIN)}
      ${fab('M-20 520 L330 500 L330 800 L-20 800 Z', '#3a3936')}${line('M330 500 L330 800', '#000', 3, 0.3)}
      <g transform="translate(560 620) rotate(90) scale(.58) translate(-500 -625)">${watch(c)}</g>`, { bg });
  }
  if (kind === 'belt') {
    if (view === 'alone') return svg(belt(c), { bg });
    const beltOn = `${fab('M380 612 L620 612 L621 650 L379 650 Z', c)}<rect x="470" y="604" width="62" height="54" rx="8" fill="none" stroke="#b8a27c" stroke-width="9"/>`;
    return svg(mannequin({ top: garments.tshirt('#F4EFE7').replace(/650/g, '620').replace(/642/g, '612'), extra: beltOn }), { bg });
  }
  return svg('', { bg });
}

/* ───────────── مشاهد الصفحة الرئيسية ───────────── */
export function sceneClothing() {
  const body = `
    <rect width="1000" height="1250" fill="#CAB39A"/>
    <path d="M220 1250 L220 420 Q220 170 500 170 Q780 170 780 420 L780 1250 Z" fill="#e2d3bf"/>
    <path d="M250 1250 L250 430 Q250 205 500 205 Q750 205 750 430 L750 1250 Z" fill="#ecdfcd"/>
    <rect x="0" y="1060" width="1000" height="190" fill="#b89e82"/><rect x="0" y="1060" width="1000" height="6" fill="#a68b70"/>
    <rect x="40" y="0" width="90" height="1060" fill="#69323E" opacity=".9"/><rect x="40" y="0" width="90" height="1060" fill="url(#lit)"/>
    <g transform="translate(130 140) scale(.74)">${mannequin({ top: garments.coat('#8a6a4f'), trouserColor: '#2b2a28' })}</g>
    <g opacity=".9"><path d="M820 300 L830 230 L850 300" stroke="#545B46" stroke-width="5" fill="none"/>${[0, 1, 2, 3, 4].map((i) => `<ellipse cx="${800 + (i % 2) * 50}" cy="${250 + i * 40}" rx="30" ry="12" fill="#545B46" transform="rotate(${i % 2 ? 30 : -30} ${800 + (i % 2) * 50} ${250 + i * 40})"/>`).join('')}</g>`;
  return svg(body);
}
export function sceneShoes() {
  const body = `<rect width="1000" height="1250" fill="#191918"/>
    <path d="M330 0 L670 0 L900 1250 L100 1250 Z" fill="#fff" opacity=".06"/>
    <path d="M420 0 L580 0 L760 1250 L240 1250 Z" fill="#fff" opacity=".05"/>
    <ellipse cx="500" cy="930" rx="300" ry="44" fill="#2b2a28"/><rect x="200" y="930" width="600" height="320" fill="#232220"/><ellipse cx="500" cy="930" rx="300" ry="44" fill="#34322f"/>
    <ellipse cx="500" cy="915" rx="250" ry="26" fill="#000" opacity=".5" filter="url(#soft)"/>
    <g transform="translate(110 400) scale(.78)">${shoeShape('sneaker', '#F4EFE7', '#69323E', '#e9e1d3')}</g>`;
  return svg(body);
}
export function sceneAccessories() {
  const body = `<rect width="1000" height="1250" fill="#69323E"/><ellipse cx="500" cy="560" rx="520" ry="460" fill="#8a4a58" opacity=".55" filter="url(#soft)"/>
    <text x="500" y="760" font-family="Tajawal, sans-serif" font-weight="800" font-size="330" text-anchor="middle" fill="#fff" opacity=".07" letter-spacing="10">NASEQ</text>
    <g transform="rotate(-10 500 640)">${cardholder('#7a3a48', 170, 430, 660, 430)}</g>`;
  return svg(body);
}
