import sharp from 'sharp';
import * as I from '../lib/illustrations.mjs';
const items = [
 I.clothingImage('tshirt','#F4EFE7','model','#efe6d8'), I.clothingImage('shirt','#a9c1d6','model','#efe6d8'), I.clothingImage('sweater','#69323E','model','#efe6d8'),
 I.clothingImage('overshirt','#545B46','alone','#efe6d8'), I.clothingImage('coat','#8a6a4f','model','#efe6d8'), I.clothingImage('bomber','#191918','model','#efe6d8'),
 I.shoeImage('sneaker','#F4EFE7','#69323E','#e9e1d3','alone','#f1ece4'), I.shoeImage('runner','#8f948a','#545B46','#efefea','alone','#f1ece4'), I.shoeImage('loafer','#2a1f1c','#000','#4a3a30','alone','#f1ece4'),
 I.shoeImage('boot','#8a6a4f','#000','#2b2a28','model','#f1ece4'), I.shoeImage('high','#69323E','#191918','#efe6d8','alone','#f1ece4'),
 I.accessoryImage('cardholder','#69323E','alone','#efe6d8'), I.accessoryImage('bag','#191918','model','#efe6d8'), I.accessoryImage('watch','#8a6a4f','model','#efe6d8'), I.accessoryImage('belt','#4a3426','alone','#efe6d8'),
 I.sceneClothing(), I.sceneShoes(), I.sceneAccessories(), I.clothingImage('trucker','#b48a62','model','#efe6d8'), I.accessoryImage('cardholder','#545B46','model','#efe6d8'),I.accessoryImage('belt','#4a3426','model','#efe6d8')
];
const bufs = await Promise.all(items.map(s=>sharp(Buffer.from(s)).resize(240,300).png().toBuffer()));
const cols=7, rows=Math.ceil(bufs.length/cols);
await sharp({create:{width:240*cols,height:300*rows,channels:3,background:'#fff'}}).composite(bufs.map((b,i)=>({input:b,left:(i%cols)*240,top:Math.floor(i/cols)*300}))).png().toFile('/tmp/prev/sheet.png');
console.log('ok');
