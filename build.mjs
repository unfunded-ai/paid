// Run node build.mjs after changing the maker. textfont.js is made by make-textfont.py (the font for the invisible words in PDFs). The three PNGs are exports of paid-icon.svg.
// The welcome-*.webp pictures and welcome.json (where the numbered dots sit) come from screenshots of Paid itself.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const file = name => new URL(name, import.meta.url);
const bytes = name => readFileSync(file(name));
const text = name => bytes(name).toString('utf8').replace(/\r\n/g, '\n');
const data = (name, type) => 'data:image/' + type + ';base64,' + bytes(name).toString('base64');
const script = name => '<script>\n' + text(name)
  .replace(/^\/\/# sourceMappingURL=.*$/gm, '')
  .replace(/<\/script/gi, '<\\/script') + '\n</script>';
const scripts = ['jspdf.umd.min.js', 'qrcode.js', 'en.js', 'es.js', 'textfont.js', 'paid.js', 'exports.js', 'help.js', 'paid-app.js'];
const documentText = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#F5F5F7">
<title>Paid</title>
<link rel="icon" href="${data('paid-icon.svg', 'svg+xml')}">
<style>
body { background: #F5F5F7; margin: 0; padding: 0 18px 56px; }
${text('maker.css')}
</style>
</head>
<body>
<main><div class="pa-maker" data-pa></div></main>
<!--
${text('qrcode-LICENSE.txt')}
-->
<script>window.PaidLogo = "${data('paid-logo.svg', 'svg+xml')}"; window.PaidSample = "${data('sample-1.jpg', 'jpeg')}";
window.PaidWelcome = {layout: ${text('welcome.json').trim()}};
${['en', 'es'].map(l => `window.PaidWelcome.${l} = ${JSON.stringify([1, 2, 3].map(i => data(`welcome-${i}-${l}.webp`, 'webp')))};`).join('\n')}</script>
${scripts.map(script).join('\n')}
</body>
</html>
`;
// Restrict the standalone file to exactly the scripts and style bundled above.
const hashes=tag=>Array.from(documentText.matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g')),
  match=>"'sha256-"+createHash('sha256').update(match[1]).digest('base64')+"'").join(' ');
const policy=[
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'",
  "connect-src 'none'", "frame-src 'self'", "script-src "+hashes('script'),
  "style-src "+hashes('style'), "style-src-attr 'unsafe-inline'",
  "img-src 'self' blob: data: https://unfunded.ai/opened/paid", "worker-src 'self'", "manifest-src 'self'"
].join('; ');
const html=documentText.replace('<meta charset="utf-8">',match=>match+
  '\n<meta http-equiv="Content-Security-Policy" content="'+policy+'">'+
  '\n<meta name="referrer" content="no-referrer">');
const worker = text('sw.js');
const version = /const revision = '[a-z0-9]+';/;
if (!version.test(worker)) throw new Error('Missing release marker in sw.js');
const hash = createHash('sha256').update(html)
  .update(worker.replace(version, '')).update(text('manifest.webmanifest'));
for (const size of [180, 192, 512]) hash.update(bytes(`icon-${size}.png`));
const id = hash.digest('hex').slice(0, 16);

// The way to Claude (link.js) is a page of its own, the only one that may talk to unfunded.ai/link.
const linkScript = '\n' + text('link.js') + '\n';
writeFileSync(file('link.html'), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self' wss://unfunded.ai; script-src 'sha256-${createHash('sha256').update(linkScript).digest('base64')}'">
<meta name="robots" content="noindex">
<title>Paid</title>
</head>
<body><script>${linkScript}</script></body>
</html>
`);
writeFileSync(file('Paid.html'), html);
writeFileSync(file('sw.js'), worker.replace(version, `const revision = '${id}';`));
