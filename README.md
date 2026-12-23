<p align="center"><img src="docs/computer.webp" alt="Paid on a computer: an invoice being typed, with its preview beside it" width="820"></p>

<h1 align="center">Paid</h1>

<p align="center"><b>A free invoice maker that tracks who owes you. Get paid your way. Nobody takes a cut.</b></p>

<p align="center"><a href="https://unfunded.ai/paid/"><b>unfunded.ai/paid</b></a> · <a href="https://unfunded.ai/paid/setup/">How to use it</a> · Phone, tablet or computer · Works offline</p>

---

Most small businesses bill from a word processor template, a notebook, or an app that wants a monthly fee and a cut of every payment. Invoices go out late, numbers get mixed up, and nobody knows who still owes what until the money runs short.

**Paid makes the invoice, numbers it and keeps track of it.** Type the customer and the work. Paid adds it up and makes a clean PDF with your name and logo. Your customer pays you directly, by Zelle, Venmo, PayPal, Cash App, check or cash. One tap marks it paid.

No account. No server. Nothing you type is ever sent anywhere.

## What it does

<img src="docs/phone.webp" alt="Who owes me on a phone: what is still owed, and each open invoice" width="230" align="right">

- **Estimates, invoices and receipts.** An estimate becomes the invoice in one tap. A paid invoice gets its receipt.
- **Who owes me.** Every open bill, how much and how late, with a polite reminder ready to paste.
- **Part payments.** Half now, half later. Paid knows what is left.
- **Pay links and a QR code.** Venmo, PayPal and Cash App open with the right amount filled in.
- **Money out and miles.** Type a purchase or a trip on one line. See what you made at the end of the month.
- **Tax time.** A file QuickBooks Online can bring in, and one spreadsheet for your accountant.
- **English or Spanish.** Work in one language, send the bill in the other.
- **Guide me.** The yellow button walks you through your first invoice, one box at a time.

## Use it

At [unfunded.ai/paid](https://unfunded.ai/paid/), press **Install Paid**. It gets its own icon and keeps itself up to date.

Or from this folder: download it (green **Code** button, then **Download ZIP**), unzip, and double-click `Paid.html`. The whole app is that one file. It works offline.

Your invoices live in that browser on that device, and nowhere else. Paid asks you to save a backup file now and then. Keep it somewhere safe. You can lock the book and the backup with a password.

## What is here

Plain JavaScript. No framework, no server.

- `Paid.html` is the finished app in one file. `build.mjs` makes it from the files below: `node build.mjs`, nothing to install.
- `paid.js` does the sums and draws the PDF. `paid-app.js` is the screens and the book of invoices. `exports.js` writes the files for QuickBooks and the accountant. `help.js` is the help and Guide me. `en.js` and `es.js` are the words. `maker.css` is the look.
- Every PDF page is a picture, so it looks the same on every device. Over it, each line is written again in invisible ink, so the words can be searched, copied and read aloud. `textfont.js` is the font for letters beyond Western ones: it has every letter's code but no shapes, so it stays small. `make-textfont.py` makes it (Python with fontTools).
- `sw.js` keeps the app's own files for offline use.
- The page carries a content security policy that allows only the scripts packed into it, no network connections (`connect-src 'none'`), and pictures only from the app's own address. So even a tampered backup file cannot run code or send anything out.
- `link.html` (made from `link.js`) is the one page that can connect, and only to unfunded.ai. It brings in invoices made in Claude. Paid loads it only on a device where somebody opened a connection file and pressed Connect. Then the business and customer names and those invoices pass through unfunded.ai. This is still being tried out and is not open to everyone yet. Without a connection nothing is sent.
- On unfunded.ai, opening Paid asks for one empty address (`/opened/paid`), so the openings can be counted. Nothing you typed is in it. A copy anywhere else counts nothing. How unfunded.ai counts: [Privacy](https://unfunded.ai/license/#privacy).
- The password lock is PBKDF2 (SHA-256, 600,000 rounds) and AES-GCM 256, from the browser's own Web Crypto.

The PDF is made with [jsPDF](https://github.com/parallax/jsPDF) (MIT), the QR codes with [QR Code Generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT, see `qrcode-LICENSE.txt`). QR Code is a registered trademark of DENSO WAVE INCORPORATED. The names in the examples are made up.

---

<p align="center"><a href="https://unfunded.ai/paid/"><b>unfunded.ai/paid</b></a> · <a href="https://unfunded.ai/apps/">All the apps</a> · <a href="https://unfunded.ai/journal/">Journal</a> · <a href="LICENSE">License</a></p>

<p align="center">Free (PolyForm Noncommercial 1.0.0, with one added permission): use it to bill for your own work or business; read it, change it, share it, just don't sell the app.<br>Made at <a href="https://unfunded.ai"><b>unfunded.ai</b></a>. Real software by one person. AI writes the code: <a href="https://unfunded.ai/about/">how it is made</a>.</p>
